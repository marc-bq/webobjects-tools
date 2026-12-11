import { OffsetRange } from "./text";

export interface JavaMember {
  name: string;
  kind: "method" | "field";
  nameRange: OffsetRange;
  typeName: string;
  /** The declared type as written, such as List<Item>. */
  rawType: string;
  paramCount: number;
  isStatic: boolean;
}

export interface JavaClassModel {
  name: string;
  nameRange: OffsetRange;
  packageName: string;
  superName?: string;
  members: JavaMember[];
}

export function parseJava(text: string): JavaClassModel[] {
  const masked = maskJava(text);
  const packageMatch = /\bpackage\s+([A-Za-z_][\w.]*)\s*;/.exec(masked);
  const packageName = packageMatch?.[1] ?? "";
  const classes: JavaClassModel[] = [];
  const classRe = /\b(?:class|interface|enum)\s+([A-Za-z_]\w*)/g;
  let match: RegExpExecArray | null;
  while ((match = classRe.exec(masked))) {
    const name = match[1];
    const nameStart = match.index + match[0].lastIndexOf(name);
    const after = masked.slice(match.index + match[0].length);
    const extendsMatch = /^\s+extends\s+([A-Za-z_][\w.]*)/.exec(after);
    const brace = masked.indexOf("{", match.index + match[0].length);
    if (brace < 0) {
      continue;
    }
    const end = matchingBrace(masked, brace);
    const body = masked.slice(brace + 1, end);
    classes.push({
      name,
      nameRange: { start: nameStart, end: nameStart + name.length },
      packageName,
      superName: extendsMatch?.[1],
      members: parseMembers(body, brace + 1, name),
    });
  }
  return classes;
}

function parseMembers(body: string, base: number, className: string): JavaMember[] {
  const members: JavaMember[] = [];
  let depth = 0;
  let i = 0;
  while (i < body.length) {
    const ch = body[i];
    if (ch === "{") {
      depth += 1;
      i += 1;
      continue;
    }
    if (ch === "}") {
      depth = Math.max(0, depth - 1);
      i += 1;
      continue;
    }
    if (depth !== 0) {
      i += 1;
      continue;
    }
    if (ch === "@") {
      i += 1;
      while (i < body.length && /[\w.]/.test(body[i])) {
        i += 1;
      }
      if (body[i] === "(") {
        let parens = 1;
        i += 1;
        while (i < body.length && parens > 0) {
          if (body[i] === "(") {
            parens += 1;
          } else if (body[i] === ")") {
            parens -= 1;
          }
          i += 1;
        }
      }
      continue;
    }
    if (!/[A-Za-z_]/.test(ch)) {
      i += 1;
      continue;
    }
    const start = i;
    while (i < body.length && /[A-Za-z0-9_]/.test(body[i])) {
      i += 1;
    }
    const word = body.slice(start, i);
    if (word === "class" || word === "interface" || word === "enum") {
      const nested = body.indexOf("{", i);
      if (nested >= 0) {
        const close = matchingBrace(body, nested);
        i = close + 1;
      }
      continue;
    }
    // Look ahead for a declaration starting at this token by scanning a statement header.
    i = start;
    const header = readHeader(body, i);
    if (!header) {
      i = start + 1;
      continue;
    }
    const member = memberFromHeader(header.text, base + header.start, className);
    if (member) {
      members.push(member);
    }
    i = header.end;
  }
  return members;
}

function readHeader(body: string, start: number): { text: string; start: number; end: number } | undefined {
  let i = start;
  let parens = 0;
  while (i < body.length) {
    const ch = body[i];
    if (ch === "(") {
      parens += 1;
    } else if (ch === ")") {
      parens = Math.max(0, parens - 1);
    } else if (parens === 0 && (ch === ";" || ch === "{" || ch === "=")) {
      return { text: body.slice(start, i), start, end: ch === "{" ? skipBlock(body, i) : i + 1 };
    } else if (parens === 0 && ch === "}") {
      return undefined;
    }
    i += 1;
  }
  return undefined;
}

function skipBlock(body: string, open: number): number {
  return matchingBrace(body, open) + 1;
}

function memberFromHeader(header: string, base: number, className: string): JavaMember | undefined {
  const cleaned = header.replace(/\s+/g, " ").trim();
  if (!cleaned || cleaned.startsWith("package ") || cleaned.startsWith("import ")) {
    return undefined;
  }
  const method = /^(.*?)\b([A-Za-z_]\w*)\s*\((.*)\)\s*(?:throws\b.*)?$/.exec(cleaned);
  if (method) {
    const before = method[1].trim();
    const name = method[2];
    if (!before || name === className) {
      return undefined;
    }
    const tokens = before.split(" ");
    const rawType = tokens[tokens.length - 1] ?? "";
    const typeName = simplifyType(rawType);
    const nameIndex = header.lastIndexOf(name);
    const params = method[3].trim();
    return {
      name,
      kind: "method",
      nameRange: { start: base + nameIndex, end: base + nameIndex + name.length },
      typeName,
      rawType,
      paramCount: params.length === 0 ? 0 : params.split(",").length,
      isStatic: /\bstatic\b/.test(before),
    };
  }
  const field = /^(.*?)\b([A-Za-z_]\w*)\s*(?:\[[\]]*\])?$/.exec(cleaned);
  if (!field) {
    return undefined;
  }
  const before = field[1].trim();
  if (!before || /^(return|throw|new|if|for|while|switch|case)$/.test(before.split(" ").pop() ?? "")) {
    return undefined;
  }
  const tokens = before.split(" ");
  const typeToken = tokens[tokens.length - 1] ?? "";
  if (!/^[A-Za-z_]/.test(typeToken) && !typeToken.includes("<") && !typeToken.includes("[")) {
    return undefined;
  }
  const name = field[2];
  const nameIndex = header.lastIndexOf(name);
  return {
    name,
    kind: "field",
    nameRange: { start: base + nameIndex, end: base + nameIndex + name.length },
    typeName: simplifyType(typeToken),
    rawType: typeToken,
    paramCount: 0,
    isStatic: /\bstatic\b/.test(before),
  };
}

export function simplifyType(type: string): string {
  const noArray = type.replace(/\[\]/g, "").trim();
  const generic = /<(.+)>$/.exec(noArray);
  const chosen = generic ? generic[1].split(",").pop()!.trim() : noArray;
  const raw = chosen.replace(/<.*>/, "").trim();
  const parts = raw.split(".");
  return parts[parts.length - 1] ?? raw;
}

function matchingBrace(text: string, open: number): number {
  let depth = 0;
  for (let i = open; i < text.length; i += 1) {
    if (text[i] === "{") {
      depth += 1;
    } else if (text[i] === "}") {
      depth -= 1;
      if (depth === 0) {
        return i;
      }
    }
  }
  return text.length;
}

function maskJava(text: string): string {
  let out = "";
  let i = 0;
  while (i < text.length) {
    if (text[i] === "/" && text[i + 1] === "/") {
      out += "  ";
      i += 2;
      while (i < text.length && text[i] !== "\n") {
        out += " ";
        i += 1;
      }
      continue;
    }
    if (text[i] === "/" && text[i + 1] === "*") {
      out += "  ";
      i += 2;
      while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) {
        out += text[i] === "\n" ? "\n" : " ";
        i += 1;
      }
      if (i < text.length) {
        out += "  ";
        i += 2;
      }
      continue;
    }
    if (text[i] === '"' || text[i] === "'") {
      const quote = text[i];
      out += quote;
      i += 1;
      while (i < text.length && text[i] !== quote) {
        if (text[i] === "\\") {
          out += "  ";
          i += 2;
          continue;
        }
        out += text[i] === "\n" ? "\n" : " ";
        i += 1;
      }
      if (i < text.length) {
        out += quote;
        i += 1;
      }
      continue;
    }
    out += text[i];
    i += 1;
  }
  return out;
}
