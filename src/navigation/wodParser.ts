import { OffsetRange } from "./text";

export type WodValueKind = "string" | "keypath" | "literal" | "parent" | "form" | "ognl" | "other";

export interface WodSegment {
  text: string;
  start: number;
  end: number;
}

export interface WodBinding {
  key: string;
  keyRange: OffsetRange;
  value: string;
  valueRange: OffsetRange;
  kind: WodValueKind;
  segments: WodSegment[];
}

export interface WodDeclaration {
  name: string;
  nameRange: OffsetRange;
  type: string;
  typeRange: OffsetRange;
  bindings: WodBinding[];
}

const LITERALS = new Set(["YES", "NO", "TRUE", "FALSE", "NULL", "NIL", "true", "false", "null", "nil"]);

export function parseWod(text: string): WodDeclaration[] {
  const declarations: WodDeclaration[] = [];
  let i = 0;

  const skip = (): void => {
    while (i < text.length) {
      const ch = text[i];
      if (ch === " " || ch === "\t" || ch === "\r" || ch === "\n") {
        i += 1;
        continue;
      }
      if (ch === "/" && text[i + 1] === "/") {
        i += 2;
        while (i < text.length && text[i] !== "\n") {
          i += 1;
        }
        continue;
      }
      if (ch === "/" && text[i + 1] === "*") {
        i += 2;
        while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) {
          i += 1;
        }
        i = Math.min(text.length, i + 2);
        continue;
      }
      break;
    }
  };

  const readIdent = (): { text: string; start: number; end: number } | undefined => {
    skip();
    if (text[i] === '"' || text[i] === "'") {
      const quote = text[i];
      const start = i + 1;
      i += 1;
      while (i < text.length && text[i] !== quote) {
        i += 1;
      }
      const end = i;
      if (text[i] === quote) {
        i += 1;
      }
      return { text: text.slice(start, end), start, end };
    }
    if (!/[A-Za-z_]/.test(text[i] ?? "")) {
      return undefined;
    }
    const start = i;
    i += 1;
    while (i < text.length && /[A-Za-z0-9_.-]/.test(text[i])) {
      i += 1;
    }
    return { text: text.slice(start, i), start, end: i };
  };

  while (i < text.length) {
    skip();
    if (i >= text.length) {
      break;
    }
    const name = readIdent();
    if (!name) {
      i += 1;
      continue;
    }
    skip();
    if (text[i] !== ":") {
      continue;
    }
    i += 1;
    const type = readIdent();
    if (!type) {
      continue;
    }
    skip();
    const declaration: WodDeclaration = {
      name: name.text,
      nameRange: { start: name.start, end: name.end },
      type: type.text,
      typeRange: { start: type.start, end: type.end },
      bindings: [],
    };
    if (text[i] === "{") {
      i += 1;
      readBindings(declaration);
    }
    declarations.push(declaration);
  }

  return declarations;

  function readBindings(declaration: WodDeclaration): void {
    while (i < text.length) {
      skip();
      if (i >= text.length || text[i] === "}") {
        if (text[i] === "}") {
          i += 1;
        }
        return;
      }
      const key = readIdent();
      if (!key) {
        i += 1;
        continue;
      }
      skip();
      if (text[i] !== "=") {
        continue;
      }
      i += 1;
      skip();
      declaration.bindings.push(readValue(key));
      skip();
      if (text[i] === ";") {
        i += 1;
      }
    }
  }

  function readValue(key: { text: string; start: number; end: number }): WodBinding {
    const start = i;
    let kind: WodValueKind = "other";
    let segments: WodSegment[] = [];

    if (text[i] === '"' || text[i] === "'") {
      const quote = text[i];
      i += 1;
      while (i < text.length && text[i] !== quote) {
        if (text[i] === "\\") {
          i += 2;
        } else {
          i += 1;
        }
      }
      if (text[i] === quote) {
        i += 1;
      }
      kind = "string";
    } else if (text[i] === "{") {
      let depth = 0;
      while (i < text.length) {
        if (text[i] === "{") {
          depth += 1;
        } else if (text[i] === "}") {
          depth -= 1;
          i += 1;
          if (depth === 0) {
            break;
          }
          continue;
        }
        i += 1;
      }
      kind = "other";
    } else if (text[i] === "~") {
      i += 1;
      while (i < text.length && text[i] !== ";" && text[i] !== "}" && text[i] !== "\n") {
        i += 1;
      }
      kind = "ognl";
    } else {
      while (i < text.length && text[i] !== ";" && text[i] !== "}" && text[i] !== "\n" && text[i] !== "\r") {
        i += 1;
      }
      while (i > start && /\s/.test(text[i - 1])) {
        i -= 1;
      }
      const raw = text.slice(start, i);
      if (LITERALS.has(raw) || /^-?\d+(\.\d+)?$/.test(raw)) {
        kind = "literal";
      } else if (raw.startsWith("^")) {
        kind = "parent";
      } else if (raw.startsWith("?")) {
        kind = "form";
        segments = keypathSegments(raw, start, 1);
      } else if (/^[A-Za-z_@]/.test(raw)) {
        kind = "keypath";
        segments = keypathSegments(raw, start, 0);
      }
    }

    return {
      key: key.text,
      keyRange: { start: key.start, end: key.end },
      value: text.slice(start, i),
      valueRange: { start, end: i },
      kind,
      segments,
    };
  }
}

function keypathSegments(raw: string, start: number, prefix: number): WodSegment[] {
  const segments: WodSegment[] = [];
  const body = raw.slice(prefix);
  const re = /[A-Za-z_][A-Za-z0-9_]*/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(body))) {
    const segStart = start + prefix + match.index;
    segments.push({ text: match[0], start: segStart, end: segStart + match[0].length });
  }
  return segments;
}
