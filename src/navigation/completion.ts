import { classChain, componentForFile, findClass, javaForComponent, WorkspaceIndex } from "./componentIndex";
import { elementDefinitionFor, elementTypeNames } from "./elementLookup";
import { JavaMember } from "./javaParser";
import { findMember, kvcNames, ownerOf } from "./kvc";
import { OffsetRange } from "./text";

export interface KeyPathCompletion {
  /** The key to insert, in KVC form (getName and isName become name). */
  key: string;
  kind: "method" | "field";
  typeName: string;
  owner: string;
  /** 0 for the class the path resolves to, 1 for its superclass, and so on. */
  depth: number;
}

export interface KeyPathCompletionResult {
  /** The partial segment under the cursor that a completion replaces. */
  range: OffsetRange;
  items: KeyPathCompletion[];
}

interface KeyPathContext {
  path: string;
}

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
const PATH = "([A-Za-z_][A-Za-z0-9_.]*)?";
const WOD_VALUE = new RegExp(`^\\s*(?:[A-Za-z_][\\w.-]*|"[^"]*"|'[^']*')\\s*=\\s*\\??${PATH}$`);
const HTML_VALUE = new RegExp(`=\\s*["']?\\s*(?:\\$|\\[\\s*)${PATH}$`);

/** Members a key path can continue with at `offset`, or undefined when the cursor is not in a key path. */
export function completeKeyPath(
  index: WorkspaceIndex,
  file: string,
  text: string,
  offset: number,
): KeyPathCompletionResult | undefined {
  const context = keyPathContext(file, text, offset);
  if (!context) {
    return undefined;
  }
  const segments = context.path.split(".");
  const partial = segments.pop() ?? "";
  if (segments.some((segment) => !IDENT.test(segment))) {
    return undefined;
  }

  const component = componentForFile(index, file);
  const java = component && javaForComponent(index, component);
  if (!java) {
    return undefined;
  }
  let chain = classChain(index, java);
  for (const segment of segments) {
    const models = chain.map((item) => item.model);
    const member = findMember(models, segment);
    if (!member) {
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

  const items: KeyPathCompletion[] = [];
  const seen = new Set<string>();
  chain.forEach((item, depth) => {
    for (const member of item.model.members) {
      if (!readable(member)) {
        continue;
      }
      const key = keyOf(member);
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      items.push({ key, kind: member.kind, typeName: member.typeName, owner: item.model.name, depth });
    }
  });
  return { range: { start: offset - partial.length, end: offset }, items };
}

function readable(member: JavaMember): boolean {
  if (member.isStatic) {
    return false;
  }
  if (member.kind === "method") {
    return member.paramCount === 0 && member.typeName !== "void";
  }
  return true;
}

function keyOf(member: JavaMember): string {
  const names = kvcNames(member.name);
  return names[names.length - 1];
}

function keyPathContext(file: string, text: string, offset: number): KeyPathContext | undefined {
  const lower = file.toLowerCase();
  if (lower.endsWith(".wod")) {
    return wodContext(text, offset);
  }
  if (lower.endsWith(".html") || lower.endsWith(".htm")) {
    return htmlContext(text, offset);
  }
  return undefined;
}

function wodContext(text: string, offset: number): KeyPathContext | undefined {
  const from = Math.max(text.lastIndexOf("{", offset - 1), text.lastIndexOf(";", offset - 1), text.lastIndexOf("\n", offset - 1)) + 1;
  const before = text.slice(from, offset);
  if (before.includes("//")) {
    return undefined;
  }
  const match = WOD_VALUE.exec(before);
  if (!match) {
    return undefined;
  }
  return { path: match[1] ?? "" };
}

function htmlContext(text: string, offset: number): KeyPathContext | undefined {
  const open = text.lastIndexOf("<", offset - 1);
  if (open < 0 || text.lastIndexOf(">", offset - 1) > open || text.startsWith("<!--", open)) {
    return undefined;
  }
  const match = HTML_VALUE.exec(text.slice(open, offset));
  if (!match) {
    return undefined;
  }
  return { path: match[1] ?? "" };
}

export interface ElementTypeCompletion {
  name: string;
  aliasOf?: string;
  origin: "builtin" | "workspace" | "alias";
}

export interface ElementTypeCompletionResult {
  range: OffsetRange;
  items: ElementTypeCompletion[];
}

/** Element types after "Name :" in a .wod file or after "<wo:" in HTML. */
export function completeElementType(
  index: WorkspaceIndex,
  file: string,
  text: string,
  offset: number,
): ElementTypeCompletionResult | undefined {
  const lower = file.toLowerCase();
  let partial: string | undefined;
  let html = false;
  if (lower.endsWith(".wod")) {
    if (insideBraces(text, offset)) {
      return undefined;
    }
    const lineStart = text.lastIndexOf("\n", offset - 1) + 1;
    const match = /^\s*(?:[A-Za-z_][\w.-]*|"[^"]*"|'[^']*')\s*:\s*([A-Za-z_][\w.]*)?$/.exec(text.slice(lineStart, offset));
    partial = match ? match[1] ?? "" : undefined;
  } else if (lower.endsWith(".html") || lower.endsWith(".htm")) {
    const open = text.lastIndexOf("<", offset - 1);
    const match = open >= 0 ? /^<wo:([A-Za-z_][\w.]*)?$/i.exec(text.slice(open, offset)) : null;
    partial = match ? match[1] ?? "" : undefined;
    html = true;
  }
  if (partial === undefined) {
    return undefined;
  }
  return {
    range: { start: offset - partial.length, end: offset },
    items: elementTypeNames(index, html),
  };
}

export interface BindingKeyCompletion {
  name: string;
  required: boolean;
  defaults?: string;
}

export interface BindingKeyCompletionResult {
  range: OffsetRange;
  element: string;
  /** "wod" inserts "key = value;", "html" inserts key="value". */
  style: "wod" | "html";
  items: BindingKeyCompletion[];
}

/** Binding keys of the element at the cursor that are not bound yet. */
export function completeBindingKey(
  index: WorkspaceIndex,
  file: string,
  text: string,
  offset: number,
): BindingKeyCompletionResult | undefined {
  const lower = file.toLowerCase();
  let element: string | undefined;
  let partial = "";
  let used = new Set<string>();
  let style: "wod" | "html";
  if (lower.endsWith(".wod")) {
    style = "wod";
    const brace = text.lastIndexOf("{", offset - 1);
    if (!insideBraces(text, offset)) {
      return undefined;
    }
    const from = Math.max(brace, text.lastIndexOf(";", offset - 1), text.lastIndexOf("\n", offset - 1)) + 1;
    const match = /^\s*([A-Za-z_]\w*)?$/.exec(text.slice(from, offset));
    const header = /:\s*([A-Za-z_][\w.]*)\s*$/.exec(text.slice(0, brace));
    if (!match || !header) {
      return undefined;
    }
    element = header[1];
    partial = match[1] ?? "";
    const close = text.indexOf("}", offset);
    const body = text.slice(brace + 1, close < 0 ? text.length : close);
    used = boundKeys(body, /([A-Za-z_]\w*)\s*=/g, offset - brace - 1);
  } else if (lower.endsWith(".html") || lower.endsWith(".htm")) {
    style = "html";
    const open = text.lastIndexOf("<", offset - 1);
    if (open < 0 || text.lastIndexOf(">", offset - 1) > open) {
      return undefined;
    }
    const before = text.slice(open, offset);
    const match = /^<wo:([A-Za-z_][\w.]*)\s(?:[^>]*\s)?([A-Za-z_]\w*)?$/i.exec(before);
    if (!match || (before.split('"').length - 1) % 2 !== 0 || (before.split("'").length - 1) % 2 !== 0) {
      return undefined;
    }
    element = match[1];
    partial = match[2] ?? "";
    const close = text.indexOf(">", offset);
    const tag = text.slice(open, close < 0 ? text.length : close);
    used = boundKeys(tag, /\s([A-Za-z_][\w:.-]*)\s*=/g, offset - open);
  } else {
    return undefined;
  }
  const definition = elementDefinitionFor(index, element, file);
  if (!definition) {
    return undefined;
  }
  const items = definition.bindings
    .filter((binding) => !used.has(binding.name))
    .map((binding) => ({ name: binding.name, required: binding.required, defaults: binding.defaults }));
  return { range: { start: offset - partial.length, end: offset }, element: definition.name, style, items };
}

/** Keys bound in `body`, leaving out the one being typed at `cursor`. */
function boundKeys(body: string, pattern: RegExp, cursor: number): Set<string> {
  const keys = new Set<string>();
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(body))) {
    const start = match.index + match[0].indexOf(match[1]);
    if (cursor >= start && cursor <= start + match[1].length) {
      continue;
    }
    keys.add(match[1]);
  }
  return keys;
}

function insideBraces(text: string, offset: number): boolean {
  return text.lastIndexOf("{", offset - 1) > text.lastIndexOf("}", offset - 1);
}
