import { OffsetRange } from "./text";
import { WodSegment } from "./wodParser";

export interface HtmlNameRef {
  name: string;
  range: OffsetRange;
  attributeRange: OffsetRange;
}

export interface HtmlBindingRef {
  path: string;
  range: OffsetRange;
  segments: WodSegment[];
  tagName: string;
  attribute: string;
}

export interface HtmlTagRef {
  localName: string;
  range: OffsetRange;
  qualified: string;
}

export interface HtmlModel {
  names: HtmlNameRef[];
  bindings: HtmlBindingRef[];
  tags: HtmlTagRef[];
}

const CONSTANTS = new Set(["true", "false", "null", "nil", "yes", "no"]);

export function parseHtml(text: string): HtmlModel {
  const names: HtmlNameRef[] = [];
  const bindings: HtmlBindingRef[] = [];
  const tags: HtmlTagRef[] = [];
  const source = maskHtmlComments(text);
  const tagRe = /<\/?([A-Za-z][\w:.-]*)\b([^>]*?)\/?>/g;
  let match: RegExpExecArray | null;
  while ((match = tagRe.exec(source))) {
    const qualified = match[1];
    const attrs = match[2] ?? "";
    const attrStart = match.index + match[0].indexOf(attrs, qualified.length);
    const local = qualified.includes(":") ? qualified.slice(qualified.indexOf(":") + 1) : qualified;
    const lower = qualified.toLowerCase();
    const isWo = lower.startsWith("wo:");
    const isWebObject = lower === "webobject" || lower === "wo";

    if (isWo) {
      const localStart = match.index + 1 + (match[0].startsWith("</") ? 1 : 0) + qualified.indexOf(":") + 1;
      tags.push({
        localName: local,
        qualified,
        range: { start: localStart, end: localStart + local.length },
      });
    }

    const attrRe = /([:@A-Za-z_][\w:.-]*)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
    let attr: RegExpExecArray | null;
    while ((attr = attrRe.exec(attrs))) {
      const attrName = attr[1];
      const quoted = attr[2] ?? attr[3];
      const bare = attr[4];
      const value = quoted ?? bare;
      if (value === undefined) {
        continue;
      }
      const raw = attr[0];
      const eq = raw.indexOf("=");
      let valueStart = attrStart + attr.index + eq + 1;
      while (valueStart < text.length && /\s/.test(text[valueStart])) {
        valueStart += 1;
      }
      const quotedValue = text[valueStart] === '"' || text[valueStart] === "'";
      if (quotedValue) {
        valueStart += 1;
      }
      const valueRange = { start: valueStart, end: valueStart + value.length };

      if (isWebObject && attrName.toLowerCase() === "name") {
        names.push({
          name: value.trim(),
          range: valueRange,
          attributeRange: { start: attrStart + attr.index, end: attrStart + attr.index + attrName.length },
        });
      }

      const binding = bindingFromValue(value, valueRange.start, qualified, attrName, isWo);
      if (binding) {
        bindings.push(binding);
      }
    }
  }
  return { names, bindings, tags };
}

function bindingFromValue(
  value: string,
  start: number,
  tagName: string,
  attribute: string,
  isWo: boolean,
): HtmlBindingRef | undefined {
  const trimmed = value.trim();
  const lead = value.length - value.trimStart().length;
  let path = "";
  let pathStart = start + lead;
  if (trimmed.startsWith("$")) {
    path = trimmed.slice(1);
    pathStart += 1;
  } else if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
    path = trimmed.slice(1, -1).trim();
    pathStart += trimmed.indexOf(path);
  } else {
    return undefined;
  }
  // Wonder helpers and flags follow the key path: "$name|reverse", "$name // VALID".
  path = /^[\^@]?[\w.@]*/.exec(path)?.[0] ?? "";
  if (!path || CONSTANTS.has(path.toLowerCase()) || /^-?\d+(\.\d+)?$/.test(path)) {
    return undefined;
  }
  if (path.startsWith("^")) {
    return undefined;
  }
  const segments: WodSegment[] = [];
  const re = /[A-Za-z_][A-Za-z0-9_]*/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(path))) {
    segments.push({
      text: match[0],
      start: pathStart + match.index,
      end: pathStart + match.index + match[0].length,
    });
  }
  if (segments.length === 0) {
    return undefined;
  }
  return {
    path,
    range: { start: pathStart, end: pathStart + path.length },
    segments,
    tagName,
    attribute,
  };
}

function maskHtmlComments(text: string): string {
  return text.replace(/<!--[\s\S]*?-->/g, (comment) => " ".repeat(comment.length));
}
