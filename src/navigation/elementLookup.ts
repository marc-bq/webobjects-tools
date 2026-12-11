import { resolveTagClassName, WO_TAG_ALIASES } from "./aliases";
import { apiDefinition, findClass, WorkspaceIndex, workspaceElementNames } from "./componentIndex";
import { BUILTIN_ELEMENTS, builtinElement, ElementDefinition } from "./elements";
import { decapitalize } from "./kvc";

/**
 * The definition of an element type: a workspace .api file first, then the built-in WebObjects
 * elements, then the settable keys of a workspace component class (with no required bindings).
 */
export function elementDefinitionFor(index: WorkspaceIndex, type: string, near: string): ElementDefinition | undefined {
  const className = resolveTagClassName(type);
  const simple = className.includes(".") ? className.slice(className.lastIndexOf(".") + 1) : className;
  const api = apiDefinition(index, simple, near);
  if (api) {
    return api;
  }
  const known = builtinElement(simple);
  if (known) {
    return known;
  }
  const java = findClass(index, simple, near);
  if (!java) {
    return undefined;
  }
  const bindings = new Map<string, { name: string; required: boolean }>();
  for (const member of java.model.members) {
    if (member.isStatic) {
      continue;
    }
    if (member.kind === "field") {
      const name = member.name.startsWith("_") ? member.name.slice(1) : member.name;
      bindings.set(name, { name, required: false });
    } else if (/^set[A-Z]/.test(member.name) && member.paramCount === 1) {
      const name = decapitalize(member.name.slice(3));
      bindings.set(name, { name, required: false });
    }
  }
  return { name: simple, bindings: [...bindings.values()], validations: [], source: java.file };
}

export interface ElementTypeName {
  name: string;
  /** For a Wonder short tag name, the element class it stands for. */
  aliasOf?: string;
  origin: "builtin" | "workspace" | "alias";
}

/** Element types a declaration or a wo: tag can name. */
export function elementTypeNames(index: WorkspaceIndex, includeAliases: boolean): ElementTypeName[] {
  const result = new Map<string, ElementTypeName>();
  for (const element of BUILTIN_ELEMENTS) {
    result.set(element.name, { name: element.name, origin: "builtin" });
  }
  for (const name of workspaceElementNames(index)) {
    if (!result.has(name)) {
      result.set(name, { name, origin: "workspace" });
    }
  }
  if (includeAliases) {
    for (const [alias, target] of Object.entries(WO_TAG_ALIASES)) {
      if (!result.has(alias) && alias === alias.toLowerCase()) {
        result.set(alias, { name: alias, aliasOf: target, origin: "alias" });
      }
    }
  }
  return [...result.values()];
}

