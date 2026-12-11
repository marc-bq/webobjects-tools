/**
 * An .api file as the visual editor edits it. Every element and attribute is kept, including ones
 * the editor does not show, and the file is written back in the layout WOLips uses.
 */

export interface XmlElement {
  tag: string;
  /** Attributes in source order. */
  attrs: Array<[string, string]>;
  children: XmlNode[];
}

export type XmlNode = XmlElement | { comment: string };

export interface ApiBinding {
  name: string;
  required: boolean;
  defaults: string;
  /** Other attributes, such as passthrough or settable, kept as they are. */
  extra: Array<[string, string]>;
}

export interface ApiValidation {
  message: string;
  /** The condition as an expression, or undefined when it uses elements the expression syntax cannot show. */
  expression?: string;
  /** The condition elements as read, kept when the expression is not edited. */
  conditions: XmlNode[];
}

export interface ApiModel {
  className: string;
  componentContent: boolean;
  /** Attributes of <wo> other than class and wocomponentcontent. */
  woExtra: Array<[string, string]>;
  bindings: ApiBinding[];
  validations: ApiValidation[];
  /** Children of <wo> that are neither bindings nor validations, such as comments. */
  other: XmlNode[];
}

export const DEFAULTS_LISTS = [
  "Actions",
  "Boolean",
  "Date Format Strings",
  "Direct Action Classes",
  "Direct Actions",
  "Frameworks",
  "MIME Types",
  "Number Format Strings",
  "Page Names",
  "Resources",
  "YES/NO",
];

const CONDITION_TAGS = new Set(["bound", "unbound", "settable", "unsettable", "gettable", "ungettable"]);

export function parseApiModel(text: string): ApiModel {
  const root = parseXml(text);
  const wo = findElement(root, "wo");
  const model: ApiModel = { className: "", componentContent: false, woExtra: [], bindings: [], validations: [], other: [] };
  if (!wo) {
    return model;
  }
  for (const [key, value] of wo.attrs) {
    if (key === "class") {
      model.className = value;
    } else if (key === "wocomponentcontent") {
      model.componentContent = /^(true|yes)$/i.test(value);
    } else {
      model.woExtra.push([key, value]);
    }
  }
  for (const child of wo.children) {
    if ("tag" in child && child.tag === "binding") {
      const binding: ApiBinding = { name: "", required: false, defaults: "", extra: [] };
      for (const [key, value] of child.attrs) {
        if (key === "name") {
          binding.name = value;
        } else if (key === "required") {
          binding.required = /^(yes|true)$/i.test(value);
        } else if (key === "defaults") {
          binding.defaults = value;
        } else {
          binding.extra.push([key, value]);
        }
      }
      model.bindings.push(binding);
    } else if ("tag" in child && child.tag === "validation") {
      const conditions = child.children;
      model.validations.push({
        message: attr(child, "message") ?? "",
        expression: conditionExpression(conditions),
        conditions,
      });
    } else {
      model.other.push(child);
    }
  }
  return model;
}

export function writeApiModel(model: ApiModel): string {
  const lines = ['<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', "<wodefinitions>"];
  const woAttrs: Array<[string, string]> = [
    ...(model.className ? ([["class", model.className]] as Array<[string, string]>) : []),
    ["wocomponentcontent", model.componentContent ? "true" : "false"],
    ...model.woExtra,
  ];
  lines.push(`\t<wo ${formatAttrs(woAttrs)}>`);
  for (const node of model.other) {
    lines.push(...writeNode(node, 2));
  }
  if (model.bindings.length > 0) {
    lines.push("");
  }
  for (const binding of model.bindings) {
    const attrs: Array<[string, string]> = [["name", binding.name]];
    if (binding.required) {
      attrs.push(["required", "YES"]);
    }
    if (binding.defaults) {
      attrs.push(["defaults", binding.defaults]);
    }
    attrs.push(...binding.extra);
    lines.push(`\t\t<binding ${formatAttrs(attrs)}/>`);
  }
  for (const validation of model.validations) {
    lines.push("", `\t\t<validation message="${escapeXml(validation.message)}">`);
    for (const node of validation.conditions) {
      lines.push(...writeNode(node, 3));
    }
    lines.push("\t\t</validation>");
  }
  lines.push("\t</wo>", "</wodefinitions>", "");
  return lines.join("\n");
}

/** Sets a validation's condition from an expression such as "unbound(a) && (bound(b) || !settable(c))". */
export function setValidationExpression(validation: ApiValidation, expression: string): void {
  const node = parseExpression(expression);
  validation.conditions = [node];
  validation.expression = conditionExpression(validation.conditions);
}

/** The expression form of condition elements, or undefined when one of them has no expression form. */
export function conditionExpression(nodes: XmlNode[]): string | undefined {
  const elements = nodes.filter((node): node is XmlElement => "tag" in node);
  if (elements.length === 0) {
    return "";
  }
  // Several top-level conditions are joined with &&; a single one needs no outer parentheses.
  const parts = elements.map((node) => expressionOf(node, elements.length === 1 ? "top" : "and"));
  if (parts.some((part) => part === undefined)) {
    return undefined;
  }
  return parts.join(" && ");
}

function expressionOf(node: XmlElement, parent: "and" | "or" | "not" | "top"): string | undefined {
  if (CONDITION_TAGS.has(node.tag)) {
    const name = attr(node, "name");
    return name === undefined || node.attrs.length !== 1 ? undefined : `${node.tag}(${name})`;
  }
  const children = node.children.filter((child): child is XmlElement => "tag" in child);
  // Inside "not" the children are joined with &&, so an "and" child needs no parentheses there.
  const parts = children.map((child) => expressionOf(child, node.tag === "not" ? "and" : (node.tag as "and" | "or")));
  if (parts.some((part) => part === undefined) || parts.length === 0 || node.attrs.length > 0) {
    return undefined;
  }
  if (node.tag === "not") {
    const inner = parts.join(" && ");
    return /^[a-z]+\([^()]*\)$/.test(inner) || /^!/.test(inner) ? `!${inner}` : `!(${inner})`;
  }
  if (node.tag !== "and" && node.tag !== "or") {
    return undefined;
  }
  const joined = parts.join(node.tag === "and" ? " && " : " || ");
  // && binds tighter than ||, so only an || inside an && needs parentheses.
  return parts.length > 1 && node.tag === "or" && parent === "and" ? `(${joined})` : joined;
}

export function parseExpression(text: string): XmlElement {
  const tokens = text.match(/\(|\)|&&|\|\||!|[A-Za-z_][\w.-]*|\S/g) ?? [];
  let i = 0;
  const fail = (message: string): never => {
    throw new Error(message);
  };
  const peek = (): string | undefined => tokens[i];
  const expect = (token: string): void => {
    if (tokens[i] !== token) {
      fail(`Expected '${token}'${tokens[i] ? ` before '${tokens[i]}'` : " at the end"}`);
    }
    i += 1;
  };
  const sequence = (op: "&&" | "||", next: () => XmlElement, tag: "and" | "or"): XmlElement => {
    const items = [next()];
    while (peek() === op) {
      i += 1;
      items.push(next());
    }
    return items.length === 1 ? items[0] : { tag, attrs: [], children: items.flatMap((item) => (item.tag === tag ? item.children : [item])) };
  };
  const unary = (): XmlElement => {
    const token = peek();
    if (token === "!") {
      i += 1;
      return { tag: "not", attrs: [], children: [unary()] };
    }
    if (token === "(") {
      i += 1;
      const inner = or();
      expect(")");
      return inner;
    }
    if (token && CONDITION_TAGS.has(token)) {
      i += 1;
      expect("(");
      const name = peek();
      if (!name || !/^[A-Za-z_][\w.-]*$/.test(name)) {
        fail(`Expected a binding name after ${token}(`);
      }
      i += 1;
      expect(")");
      return { tag: token, attrs: [["name", name!]], children: [] };
    }
    return fail(token ? `Unexpected '${token}'. Use bound(x), unbound(x), settable(x), unsettable(x), gettable(x), ungettable(x), !, &&, ||, and parentheses.` : "Empty condition");
  };
  const and = (): XmlElement => sequence("&&", unary, "and");
  const or = (): XmlElement => sequence("||", and, "or");
  const result = or();
  if (i < tokens.length) {
    fail(`Unexpected '${tokens[i]}'`);
  }
  return result;
}

function writeNode(node: XmlNode, depth: number): string[] {
  const pad = "\t".repeat(depth);
  if (!("tag" in node)) {
    return [`${pad}<!--${node.comment}-->`];
  }
  const attrs = node.attrs.length > 0 ? ` ${formatAttrs(node.attrs)}` : "";
  if (node.children.length === 0) {
    return [`${pad}<${node.tag}${attrs}/>`];
  }
  return [`${pad}<${node.tag}${attrs}>`, ...node.children.flatMap((child) => writeNode(child, depth + 1)), `${pad}</${node.tag}>`];
}

function formatAttrs(attrs: Array<[string, string]>): string {
  return attrs.map(([key, value]) => `${key}="${escapeXml(value)}"`).join(" ");
}

function attr(node: XmlElement, name: string): string | undefined {
  return node.attrs.find(([key]) => key === name)?.[1];
}

function findElement(node: XmlElement, tag: string): XmlElement | undefined {
  for (const child of node.children) {
    if (!("tag" in child)) {
      continue;
    }
    if (child.tag === tag) {
      return child;
    }
    const nested = findElement(child, tag);
    if (nested) {
      return nested;
    }
  }
  return undefined;
}

function parseXml(text: string): XmlElement {
  const root: XmlElement = { tag: "#root", attrs: [], children: [] };
  const stack: XmlElement[] = [root];
  const re = /<!--([\s\S]*?)-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text))) {
    const top = stack[stack.length - 1];
    if (match[1] !== undefined) {
      top.children.push({ comment: match[1] });
      continue;
    }
    if (!match[3]) {
      continue;
    }
    if (match[2]) {
      const at = stack.map((item) => item.tag).lastIndexOf(match[3]);
      if (at > 0) {
        stack.length = at;
      }
      continue;
    }
    const attrs: Array<[string, string]> = [];
    const attrRe = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let a: RegExpExecArray | null;
    while ((a = attrRe.exec(match[4]))) {
      attrs.push([a[1], unescapeXml(a[2] ?? a[3] ?? "")]);
    }
    const element: XmlElement = { tag: match[3], attrs, children: [] };
    top.children.push(element);
    if (!match[5]) {
      stack.push(element);
    }
  }
  return root;
}

function escapeXml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/'/g, "&apos;");
}

function unescapeXml(text: string): string {
  return text
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&amp;/g, "&");
}
