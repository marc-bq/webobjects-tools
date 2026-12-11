import { classChain, componentForFile, findClass, javaForComponent, WorkspaceIndex } from "./componentIndex";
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
