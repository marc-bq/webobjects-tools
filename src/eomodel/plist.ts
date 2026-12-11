/**
 * Property lists as EOModel files store them: the old OpenStep text format and Apple's XML format.
 * Values keep enough of their source form to be written back the same way.
 */

export type PlistValue = string | PlistValue[] | PlistDict | PlistData | PlistTyped;
export interface PlistDict {
  [key: string]: PlistValue;
}

/** <hex data> in OpenStep, <data> base64 in XML. Bytes are kept as written. */
export class PlistData {
  constructor(public readonly text: string) {}
}

/** XML scalar types other than string. OpenStep files only hold strings. */
export class PlistTyped {
  constructor(
    public readonly kind: "integer" | "real" | "true" | "false" | "date",
    public readonly value: string,
  ) {}
}

export type PlistFormat = "openstep" | "xml";

export function isDict(value: PlistValue | undefined): value is PlistDict {
  return typeof value === "object" && value !== null && !Array.isArray(value) && !(value instanceof PlistData) && !(value instanceof PlistTyped);
}

/** The text of a scalar value, or undefined for collections and data. */
export function scalar(value: PlistValue | undefined): string | undefined {
  if (typeof value === "string") {
    return value;
  }
  if (value instanceof PlistTyped) {
    return value.kind === "true" ? "true" : value.kind === "false" ? "false" : value.value;
  }
  return undefined;
}

export function detectFormat(text: string): PlistFormat {
  return /^\s*(<\?xml|<!DOCTYPE|<plist)/.test(text) ? "xml" : "openstep";
}

export function parsePlist(text: string): PlistValue {
  return detectFormat(text) === "xml" ? parseXmlPlist(text) : parseOpenStep(text);
}

export function writePlist(value: PlistValue, format: PlistFormat): string {
  return format === "xml" ? writeXmlPlist(value) : `${writeOpenStep(value, 0)}\n`;
}

// OpenStep text format.

/** Where each dictionary and array of a parsed OpenStep file sits in its text. */
export type SourceSpans = WeakMap<object, ContainerSpan>;

export interface EntrySpan {
  /** Start of the key. */
  start: number;
  valueStart: number;
  valueEnd: number;
  /** End of the entry, after its ";". */
  end: number;
}

export interface ContainerSpan {
  start: number;
  end: number;
  /** Canonical form of the value as parsed, to tell whether it changed since. */
  canon: string;
  entries?: Map<string, EntrySpan>;
}

export function parseOpenStep(text: string, spans?: SourceSpans): PlistValue {
  let i = 0;
  const fail = (message: string): never => {
    const line = text.slice(0, i).split("\n").length;
    throw new Error(`${message} at line ${line}`);
  };
  const skip = (): void => {
    for (;;) {
      while (i < text.length && /\s/.test(text[i])) {
        i += 1;
      }
      if (text.startsWith("//", i)) {
        const end = text.indexOf("\n", i);
        i = end < 0 ? text.length : end + 1;
      } else if (text.startsWith("/*", i)) {
        const end = text.indexOf("*/", i + 2);
        i = end < 0 ? text.length : end + 2;
      } else {
        return;
      }
    }
  };
  const value = (): PlistValue => {
    skip();
    const ch = text[i];
    if (ch === "{") {
      const start = i;
      i += 1;
      const dict: PlistDict = {};
      const entries = new Map<string, EntrySpan>();
      for (;;) {
        skip();
        if (text[i] === "}") {
          i += 1;
          spans?.set(dict, { start, end: i, canon: canon(dict), entries });
          return dict;
        }
        const keyStart = i;
        const key = value();
        if (typeof key !== "string") {
          fail("Expected a key");
        }
        skip();
        if (text[i] !== "=") {
          fail("Expected '='");
        }
        i += 1;
        skip();
        const valueStart = i;
        dict[key as string] = value();
        const valueEnd = i;
        skip();
        if (text[i] === ";") {
          i += 1;
        } else if (text[i] !== "}") {
          fail("Expected ';'");
        }
        entries.set(key as string, { start: keyStart, valueStart, valueEnd, end: text[i - 1] === ";" ? i : valueEnd });
      }
    }
    if (ch === "(") {
      const start = i;
      i += 1;
      const array: PlistValue[] = [];
      for (;;) {
        skip();
        if (text[i] === ")") {
          i += 1;
          spans?.set(array, { start, end: i, canon: canon(array) });
          return array;
        }
        array.push(value());
        skip();
        if (text[i] === ",") {
          i += 1;
        } else if (text[i] !== ")") {
          fail("Expected ','");
        }
      }
    }
    if (ch === '"' || ch === "'") {
      i += 1;
      let out = "";
      while (i < text.length && text[i] !== ch) {
        if (text[i] === "\\") {
          i += 1;
          const esc = text[i];
          const map: Record<string, string> = { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f", a: "\x07", v: "\v", '"': '"', "'": "'", "\\": "\\" };
          if (esc === "U" || esc === "u") {
            out += String.fromCharCode(parseInt(text.slice(i + 1, i + 5), 16));
            i += 5;
            continue;
          }
          if (/[0-7]/.test(esc)) {
            const octal = /^[0-7]{1,3}/.exec(text.slice(i))![0];
            out += String.fromCharCode(parseInt(octal, 8));
            i += octal.length;
            continue;
          }
          out += map[esc] ?? esc;
          i += 1;
          continue;
        }
        out += text[i];
        i += 1;
      }
      i += 1;
      return out;
    }
    if (ch === "<") {
      const end = text.indexOf(">", i);
      if (end < 0) {
        fail("Unterminated data");
      }
      const data = new PlistData(text.slice(i + 1, end).replace(/\s+/g, ""));
      i = end + 1;
      return data;
    }
    const match = /^[A-Za-z0-9_$+\/:.\-]+/.exec(text.slice(i, i + 4096));
    if (!match) {
      return fail(`Unexpected '${ch ?? "end of file"}'`);
    }
    i += match[0].length;
    return match[0];
  };
  const result = value();
  skip();
  if (i < text.length) {
    fail("Unexpected text after the property list");
  }
  return result;
}

/** A string that is equal for equal values, to tell whether a parsed container changed. */
export function canon(value: PlistValue): string {
  if (typeof value === "string") {
    return JSON.stringify(value);
  }
  if (value instanceof PlistData) {
    return `<${value.text}>`;
  }
  if (value instanceof PlistTyped) {
    return `#${value.kind}:${value.value}`;
  }
  if (Array.isArray(value)) {
    return `[${value.map(canon).join(",")}]`;
  }
  return `{${Object.keys(value)
    .map((key) => `${JSON.stringify(key)}:${canon(value[key])}`)
    .join(",")}}`;
}

/**
 * Writes `value` back into the OpenStep `text` it was parsed from (with `spans`), changing only
 * the entries and elements that differ. Untouched parts keep their exact bytes, so files written by
 * EOModeler, Entity Modeler, or by hand keep their layout. New keys go in alphabetical position when
 * the existing keys are sorted, as the modelers write them.
 */
export function patchOpenStep(text: string, spans: SourceSpans, value: PlistValue): string {
  const root = spans.get(value as object);
  if (!root) {
    return writePlist(value, "openstep");
  }
  return text.slice(0, root.start) + emitPatched(text, spans, value, 0) + text.slice(root.end);
}

function emitPatched(text: string, spans: SourceSpans, value: PlistValue, indent: number): string {
  const span = typeof value === "object" && !(value instanceof PlistData) && !(value instanceof PlistTyped) ? spans.get(value) : undefined;
  if (!span) {
    return writeOpenStep(value, indent);
  }
  const original = text.slice(span.start, span.end);
  if (canon(value) === span.canon) {
    return original;
  }
  if (Array.isArray(value)) {
    if (!value.some((item) => isCollection(item)) || !original.includes("\n")) {
      return writeOpenStep(value, indent);
    }
    const itemIndent = lineIndent(text, firstNonSpace(text, span.start + 1));
    const pad = " ".repeat(indent * 4);
    const items = value.map((item) => emitPatched(text, spans, item, Math.floor(itemIndent.length / 4)));
    return items.length === 0 ? "()" : `(\n${items.map((item) => `${itemIndent}${item}`).join(", \n")}\n${pad})`;
  }
  const dict = value as PlistDict;
  const entries = span.entries!;
  if (entries.size === 0) {
    return writeOpenStep(dict, indent);
  }
  const multiline = original.includes("\n");
  const edits: Array<{ start: number; end: number; text: string }> = [];
  const originalKeys = [...entries.keys()];
  const kept = originalKeys.filter((key) => key in dict);
  if (kept.length === 0) {
    return writeOpenStep(dict, indent);
  }
  const sorted = originalKeys.every((key, index) => index === 0 || originalKeys[index - 1].localeCompare(key) <= 0);
  const lastKept = entries.get(kept[kept.length - 1])!;
  const lastKeptIndex = originalKeys.indexOf(kept[kept.length - 1]);
  if (lastKeptIndex < originalKeys.length - 1) {
    // Entries removed after the last kept one go together with the separator before them.
    edits.push({ start: lastKept.end, end: entries.get(originalKeys[originalKeys.length - 1])!.end, text: "" });
  }
  originalKeys.forEach((key, index) => {
    const entry = entries.get(key)!;
    if (!(key in dict)) {
      if (index < lastKeptIndex) {
        edits.push({ start: entry.start, end: entries.get(originalKeys[index + 1])!.start, text: "" });
      }
    } else {
      const entryIndent = Math.floor(lineIndent(text, entry.start).length / 4);
      const patched = emitPatched(text, spans, dict[key], entryIndent);
      if (patched !== text.slice(entry.valueStart, entry.valueEnd)) {
        edits.push({ start: entry.valueStart, end: entry.valueEnd, text: patched });
      }
    }
  });
  const last = lastKept;
  const indentText = multiline ? lineIndent(text, last.start) : "";
  for (const key of Object.keys(dict)) {
    if (entries.has(key)) {
      continue;
    }
    const entryText = `${quote(key)} = ${writeOpenStep(dict[key], Math.floor(indentText.length / 4))};`;
    const before = sorted ? originalKeys.find((other) => other.localeCompare(key) > 0 && other in dict) : undefined;
    if (before) {
      const at = entries.get(before)!.start;
      edits.push({ start: at, end: at, text: multiline ? `${entryText} \n${indentText}` : `${entryText} ` });
    } else {
      edits.push({ start: last.end, end: last.end, text: multiline ? ` \n${indentText}${entryText}` : ` ${entryText}` });
    }
  }
  edits.sort((a, b) => b.start - a.start || b.end - a.end);
  let out = original;
  for (const edit of edits) {
    out = out.slice(0, edit.start - span.start) + edit.text + out.slice(edit.end - span.start);
  }
  return out;
}

function firstNonSpace(text: string, from: number): number {
  let i = from;
  while (i < text.length && /\s/.test(text[i])) {
    i += 1;
  }
  return i;
}

/** The spaces at the start of the line that holds `at`. */
function lineIndent(text: string, at: number): string {
  const lineStart = text.lastIndexOf("\n", at - 1) + 1;
  return /^[ \t]*/.exec(text.slice(lineStart))![0];
}

// EOModeler and Entity Modeler quote anything beyond letters and digits, underscores included.
const BARE = /^[A-Za-z0-9]+$/;
const INLINE_LIMIT = 80;

/** Writes the layout EOModeler and Entity Modeler use: 4-space indents and "; " after each entry. */
export function writeOpenStep(value: PlistValue, indent: number): string {
  if (typeof value === "string") {
    return quote(value);
  }
  if (value instanceof PlistData) {
    return `<${value.text}>`;
  }
  if (value instanceof PlistTyped) {
    return quote(scalar(value)!);
  }
  const pad = " ".repeat(indent * 4);
  const inner = " ".repeat((indent + 1) * 4);
  if (Array.isArray(value)) {
    if (value.length === 0) {
      return "()";
    }
    const items = value.map((item) => writeOpenStep(item, indent + 1));
    const flat = `(${items.join(", ")})`;
    if (!items.some((item) => item.includes("\n")) && value.every((item) => !isDict(item) && !Array.isArray(item))) {
      return flat;
    }
    if (value.every((item) => isDict(item)) && items.every((item) => !item.includes("\n")) && flat.length + indent * 4 <= INLINE_LIMIT) {
      return flat;
    }
    return `(\n${items.map((item) => `${inner}${item}`).join(", \n")}\n${pad})`;
  }
  const keys = Object.keys(value);
  if (keys.length === 0) {
    return "{}";
  }
  const entries = keys.map((key) => `${quote(key)} = ${writeOpenStep(value[key], indent + 1)}; `);
  const flat = `{${entries.join("")}}`;
  const simple = keys.every((key) => !isCollection(value[key]) || isEmptyCollection(value[key]));
  if (simple && flat.length + indent * 4 <= INLINE_LIMIT) {
    return flat;
  }
  return `{\n${entries.map((entry) => `${inner}${entry}`).join("\n")}\n${pad}}`;
}

function isCollection(value: PlistValue): boolean {
  return Array.isArray(value) || isDict(value);
}

function isEmptyCollection(value: PlistValue): boolean {
  return Array.isArray(value) ? value.length === 0 : isDict(value) && Object.keys(value).length === 0;
}

function quote(text: string): string {
  if (BARE.test(text)) {
    return text;
  }
  const escaped = text.replace(/[\\"\n\t\r]/g, (ch) => ({ "\\": "\\\\", '"': '\\"', "\n": "\\n", "\t": "\\t", "\r": "\\r" })[ch]!);
  return `"${escaped}"`;
}

// XML format.

export function parseXmlPlist(text: string): PlistValue {
  const tokens = text
    .replace(/<\?xml[\s\S]*?\?>/, "")
    .replace(/<!DOCTYPE[\s\S]*?>/, "")
    .replace(/<!--[\s\S]*?-->/g, "");
  const re = /<(\/?)([A-Za-z]+)\s*[^>]*?(\/?)>|([^<]+)/g;
  const list: Array<{ close: boolean; tag?: string; empty: boolean; text?: string }> = [];
  let match: RegExpExecArray | null;
  while ((match = re.exec(tokens))) {
    if (match[4] !== undefined) {
      list.push({ close: false, empty: false, text: decodeXml(match[4]) });
    } else {
      list.push({ close: match[1] === "/", tag: match[2], empty: match[3] === "/" });
    }
  }
  let i = 0;
  const textUntil = (tag: string): string => {
    let out = "";
    while (i < list.length && !(list[i].close && list[i].tag === tag)) {
      out += list[i].text ?? "";
      i += 1;
    }
    i += 1;
    return out;
  };
  const value = (): PlistValue => {
    while (i < list.length && list[i].text !== undefined) {
      i += 1;
    }
    const token = list[i];
    if (!token || token.close) {
      throw new Error("Unexpected end of XML property list");
    }
    i += 1;
    switch (token.tag) {
      case "plist":
        return value();
      case "dict": {
        const dict: PlistDict = {};
        if (token.empty) {
          return dict;
        }
        for (;;) {
          while (list[i]?.text !== undefined) {
            i += 1;
          }
          if (!list[i] || (list[i].close && list[i].tag === "dict")) {
            i += 1;
            return dict;
          }
          i += 1;
          const key = textUntil("key");
          dict[key] = value();
        }
      }
      case "array": {
        const array: PlistValue[] = [];
        if (token.empty) {
          return array;
        }
        for (;;) {
          while (list[i]?.text !== undefined) {
            i += 1;
          }
          if (!list[i] || (list[i].close && list[i].tag === "array")) {
            i += 1;
            return array;
          }
          array.push(value());
        }
      }
      case "string":
        return token.empty ? "" : textUntil("string");
      case "data":
        return new PlistData(token.empty ? "" : textUntil("data").replace(/\s+/g, ""));
      case "integer":
      case "real":
      case "date":
        return new PlistTyped(token.tag, token.empty ? "" : textUntil(token.tag).trim());
      case "true":
      case "false":
        if (!token.empty) {
          textUntil(token.tag);
        }
        return new PlistTyped(token.tag, token.tag);
      default:
        throw new Error(`Unknown property list element <${token.tag}>`);
    }
  };
  return value();
}

export function writeXmlPlist(value: PlistValue): string {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
  ];
  const write = (item: PlistValue, depth: number): void => {
    const pad = "\t".repeat(depth);
    if (typeof item === "string") {
      lines.push(`${pad}<string>${encodeXml(item)}</string>`);
    } else if (item instanceof PlistData) {
      lines.push(`${pad}<data>${item.text}</data>`);
    } else if (item instanceof PlistTyped) {
      lines.push(item.kind === "true" || item.kind === "false" ? `${pad}<${item.kind}/>` : `${pad}<${item.kind}>${encodeXml(item.value)}</${item.kind}>`);
    } else if (Array.isArray(item)) {
      if (item.length === 0) {
        lines.push(`${pad}<array/>`);
        return;
      }
      lines.push(`${pad}<array>`);
      item.forEach((child) => write(child, depth + 1));
      lines.push(`${pad}</array>`);
    } else {
      const keys = Object.keys(item);
      if (keys.length === 0) {
        lines.push(`${pad}<dict/>`);
        return;
      }
      lines.push(`${pad}<dict>`);
      for (const key of keys) {
        lines.push(`${pad}\t<key>${encodeXml(key)}</key>`);
        write(item[key], depth + 1);
      }
      lines.push(`${pad}</dict>`);
    }
  };
  write(value, 0);
  lines.push("</plist>");
  return `${lines.join("\n")}\n`;
}

function decodeXml(text: string): string {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&amp;/g, "&");
}

function encodeXml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
