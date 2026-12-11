import * as fs from "fs";
import * as path from "path";
import { classChain, componentForFile, findClass, javaForComponent, WorkspaceIndex } from "./componentIndex";
import { elementDefinitionFor } from "./elementLookup";
import { BoundValue, validate } from "./elements";
import { parseHtml } from "./htmlParser";
import { findMember, ownerOf } from "./kvc";
import { FileText, readDisk } from "./resolve";
import { OffsetRange } from "./text";
import { parseWod, WodSegment } from "./wodParser";

export type ProblemSeverity = "error" | "warning";

export interface Problem {
  range: OffsetRange;
  message: string;
  severity: ProblemSeverity;
  code: "missing-declaration" | "unused-declaration" | "duplicate-declaration" | "invalid-bindings" | "unknown-key";
}

const WO_COMPONENT_KEYS = [
  "application",
  "baseURL",
  "bindingKeys",
  "context",
  "frameworkName",
  "hasSession",
  "isCachingEnabled",
  "isEventLoggingEnabled",
  "isStateless",
  "name",
  "parent",
  "path",
  "session",
  "synchronizesVariablesWithBindings",
  "templateName",
  "class",
  "hashCode",
  "toString",
];
const ERX_COMPONENT_KEYS = [...WO_COMPONENT_KEYS, "browser", "componentName", "dynamicBindings", "localizer"];

/** Framework superclasses whose readable keys are known, so a missing key can be reported with confidence. */
const KNOWN_BASES: Record<string, Set<string>> = {
  Object: new Set(["class", "hashCode", "toString"]),
  WOComponent: new Set(WO_COMPONENT_KEYS),
  ERXComponent: new Set(ERX_COMPONENT_KEYS),
  ERXNonSynchronizingComponent: new Set(ERX_COMPONENT_KEYS),
  ERXStatelessComponent: new Set(ERX_COMPONENT_KEYS),
};

const COLLECTION = /^(?:NS(?:Mutable)?(?:Array|Dictionary|Set)|(?:Array|Linked)?List|(?:Hash|Tree|LinkedHash)?Map|(?:Hash|Tree|LinkedHash)?Set|Collection|Iterable|Object)$/;

/** Problems in an HTML or .wod component file. Other files have none. */
export function analyzeFile(index: WorkspaceIndex, file: string, text: string, read: FileText = readDisk): Problem[] {
  const lower = file.toLowerCase();
  if (lower.endsWith(".wod")) {
    return analyzeWod(index, file, text, read);
  }
  if (lower.endsWith(".html") || lower.endsWith(".htm")) {
    return analyzeHtml(index, file, text, read);
  }
  return [];
}

function analyzeHtml(index: WorkspaceIndex, file: string, text: string, read: FileText): Problem[] {
  const problems: Problem[] = [];
  const model = parseHtml(text);
  const component = componentForFile(index, file);

  if (model.names.length > 0) {
    const wodFile = component?.wod ?? siblingWod(file);
    const wodText = wodFile ? read(wodFile) : undefined;
    const declared = new Set(wodText === undefined ? [] : parseWod(wodText).map((item) => item.name));
    for (const name of model.names) {
      if (!declared.has(name.name)) {
        problems.push({
          range: name.range,
          message: wodFile
            ? `No declaration '${name.name}' in ${path.basename(wodFile)}`
            : `No .wod file declares '${name.name}'`,
          severity: "error",
          code: "missing-declaration",
        });
      }
    }
  }

  for (const tag of inlineTags(text)) {
    const definition = elementDefinitionFor(index, tag.type, file);
    if (!definition) {
      continue;
    }
    for (const message of validate(definition, tag.bound)) {
      problems.push({ range: tag.typeRange, message: `${definition.name}: ${message}`, severity: "warning", code: "invalid-bindings" });
    }
  }

  for (const binding of model.bindings) {
    if (binding.path.includes("@")) {
      continue;
    }
    const problem = checkKeyPath(index, file, binding.segments);
    if (problem) {
      problems.push(problem);
    }
  }
  return problems;
}

function analyzeWod(index: WorkspaceIndex, file: string, text: string, read: FileText): Problem[] {
  const problems: Problem[] = [];
  const declarations = parseWod(text);
  const component = componentForFile(index, file);
  const htmlFiles = component?.html ?? [];
  const used = new Set<string>();
  let htmlRead = false;
  for (const html of htmlFiles) {
    const htmlText = read(html);
    if (htmlText === undefined) {
      continue;
    }
    htmlRead = true;
    for (const name of parseHtml(htmlText).names) {
      used.add(name.name);
    }
  }

  const seen = new Set<string>();
  for (const declaration of declarations) {
    if (seen.has(declaration.name)) {
      problems.push({
        range: declaration.nameRange,
        message: `Duplicate declaration '${declaration.name}'`,
        severity: "error",
        code: "duplicate-declaration",
      });
    }
    seen.add(declaration.name);

    if (htmlRead && !used.has(declaration.name)) {
      problems.push({
        range: declaration.nameRange,
        message: `'${declaration.name}' is not used in ${htmlFiles.map((item) => path.basename(item)).join(", ")}`,
        severity: "warning",
        code: "unused-declaration",
      });
    }

    const definition = elementDefinitionFor(index, declaration.type, file);
    if (definition) {
      const bound = new Map<string, BoundValue>();
      for (const binding of declaration.bindings) {
        bound.set(binding.key, { settable: binding.kind === "keypath" || binding.kind === "form" });
      }
      for (const message of validate(definition, bound)) {
        problems.push({ range: declaration.nameRange, message: `${definition.name}: ${message}`, severity: "warning", code: "invalid-bindings" });
      }
    }

    for (const binding of declaration.bindings) {
      if (binding.kind !== "keypath" || binding.value.includes("@")) {
        continue;
      }
      const problem = checkKeyPath(index, file, binding.segments);
      if (problem) {
        problems.push(problem);
      }
    }
  }
  return problems;
}

/**
 * Reports the first segment of a key path that the component's classes do not answer.
 * Stays silent whenever a class along the way is not fully known: a superclass or a member type
 * outside the workspace, or a collection, whose keys KVC resolves at run time.
 */
export function checkKeyPath(index: WorkspaceIndex, file: string, segments: WodSegment[]): Problem | undefined {
  const component = componentForFile(index, file);
  const java = component && javaForComponent(index, component);
  if (!java || segments.length === 0) {
    return undefined;
  }
  let chain = classChain(index, java);
  for (let i = 0; i < segments.length; i += 1) {
    const segment = segments[i];
    const models = chain.map((item) => item.model);
    const member = findMember(models, segment.text);
    if (!member) {
      const last = chain[chain.length - 1].model;
      const base = last.superName ? last.superName.split(".").pop()! : "Object";
      const inWorkspace = last.superName !== undefined && findClass(index, base, chain[chain.length - 1].file) !== undefined;
      const known = inWorkspace ? undefined : KNOWN_BASES[base];
      if (!known || known.has(segment.text)) {
        return undefined;
      }
      return {
        range: { start: segment.start, end: segment.end },
        message: `Unknown key '${segment.text}' on ${chain[0].model.name}`,
        severity: "warning",
        code: "unknown-key",
      };
    }
    if (i === segments.length - 1) {
      return undefined;
    }
    const raw = member.rawType.replace(/<.*$/, "").split(".").pop() ?? "";
    if (member.rawType.includes("<") || member.rawType.includes("[") || COLLECTION.test(raw)) {
      return undefined;
    }
    const owner = ownerOf(models, member);
    const ownerFile = chain.find((item) => item.model === owner)?.file ?? java.file;
    const next = findClass(index, member.typeName, ownerFile);
    if (!next) {
      return undefined;
    }
    chain = classChain(index, next);
  }
  return undefined;
}

interface InlineTag {
  type: string;
  typeRange: OffsetRange;
  bound: Map<string, BoundValue>;
}

/** Opening <wo:...> tags with the attributes they bind. */
function inlineTags(text: string): InlineTag[] {
  const source = text.replace(/<!--[\s\S]*?-->/g, (comment) => " ".repeat(comment.length));
  const tags: InlineTag[] = [];
  const tagRe = /<wo:([A-Za-z_][\w.]*)((?:\s+[^>]*?)?)\/?>/gi;
  let match: RegExpExecArray | null;
  while ((match = tagRe.exec(source))) {
    const typeStart = match.index + 4;
    const bound = new Map<string, BoundValue>();
    const attrRe = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
    let attr: RegExpExecArray | null;
    while ((attr = attrRe.exec(match[2]))) {
      const value = (attr[2] ?? attr[3] ?? attr[4] ?? "").trim();
      // Namespaced attributes such as loc:value or ognl:value bind the plain key.
      bound.set(attr[1].replace(/^[\w.-]*:/, ""), { settable: value.startsWith("$") || value.startsWith("[") });
    }
    tags.push({ type: match[1], typeRange: { start: typeStart, end: typeStart + match[1].length }, bound });
  }
  return tags;
}

function siblingWod(file: string): string | undefined {
  const dir = path.dirname(file);
  const base = path.basename(dir).endsWith(".wo")
    ? path.basename(dir).slice(0, -3)
    : path.basename(file).replace(/\.[^.]+$/, "");
  const candidate = path.join(dir, `${base}.wod`);
  return fs.existsSync(candidate) ? candidate : undefined;
}
