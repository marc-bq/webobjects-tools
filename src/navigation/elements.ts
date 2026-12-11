import * as fs from "fs";
import * as path from "path";
import { resolveTagClassName } from "./aliases";

export type Condition =
  | { op: "and" | "or" | "not"; children: Condition[] }
  | { op: "bound" | "unbound" | "settable" | "unsettable" | "gettable" | "ungettable"; name: string };

export interface Validation {
  message: string;
  /** The definition is violated when this condition holds. */
  condition: Condition;
}

export interface BindingDefinition {
  name: string;
  required: boolean;
  defaults?: string;
}

export interface ElementDefinition {
  name: string;
  bindings: BindingDefinition[];
  validations: Validation[];
  /** "builtin" or the .api file the definition was read from. */
  source: string;
}

/** What a binding is set to, as far as validations need to know. */
export interface BoundValue {
  /** True when the value can be written back, such as a key path. Literals and strings are not settable. */
  settable: boolean;
}

function oneOf(...names: string[]): Validation {
  const quoted = names.map((name) => `'${name}'`);
  const list = quoted.length > 1 ? `${quoted.slice(0, -1).join(", ")} or ${quoted[quoted.length - 1]}` : quoted[0];
  return {
    message: `One of ${list} is required`,
    condition: { op: "and", children: names.map((name) => ({ op: "unbound" as const, name })) },
  };
}

function builtin(name: string, spec: string, validations: Validation[] = []): ElementDefinition {
  const bindings = spec
    .split(/\s+/)
    .filter(Boolean)
    .map((item) => ({ name: item.replace(/!$/, ""), required: item.endsWith("!") }));
  return { name, bindings, validations, source: "builtin" };
}

const ACTIONS = ["action", "pageName", "href", "directActionName", "actionClass"];
const RESOURCE = "filename framework src data mimeType key";

/** Dynamic elements of WebObjects 5.4. Required bindings end in "!". */
export const BUILTIN_ELEMENTS: ElementDefinition[] = [
  builtin("WOActionURL", "action pageName href directActionName actionClass queryDictionary fragmentIdentifier secure", [oneOf(...ACTIONS)]),
  builtin("WOActiveImage", `action href pageName directActionName actionClass ${RESOURCE} imageMapFile name disabled x y queryDictionary alt border width height`, [oneOf("filename", "src", "data")]),
  builtin("WOApplet", "code! codebase archive archiveNames height width hspace vspace name align object agcArchive agcArchiveNames associationClass"),
  builtin("WOBody", RESOURCE),
  builtin("WOBrowser", "list! item displayString value selections selectedValues name disabled multiple size escapeHTML"),
  builtin("WOCheckBox", "checked selection value name disabled", [oneOf("checked", "selection")]),
  builtin("WOCheckBoxList", "list! item index selections! prefix suffix displayString value name disabled escapeHTML"),
  builtin("WOComponentContent", ""),
  builtin("WOConditional", "condition! negate"),
  builtin("WOEmbeddedObject", `value ${RESOURCE}`, [oneOf("src", "filename", "value")]),
  builtin("WOFileUpload", "data filePath inputStream streamToFilePath overwrite finalFilePath bufferSize copyData mimeType name disabled size", [oneOf("data", "inputStream", "streamToFilePath")]),
  builtin("WOForm", "action href directActionName actionClass queryDictionary multipleSubmit fragmentIdentifier secure enctype name disabled method"),
  builtin("WOFrame", "action pageName src value name directActionName actionClass queryDictionary", [oneOf("action", "pageName", "src", "value", "directActionName")]),
  builtin("WOGenericContainer", "elementName! omitTags formValue formValues invokeAction name otherTagString"),
  builtin("WOGenericElement", "elementName! omitTags formValue formValues invokeAction name otherTagString"),
  builtin("WOHiddenField", "value! name disabled formatter dateformat numberformat escapeHTML"),
  builtin("WOHyperlink", "action pageName href directActionName actionClass string target disabled fragmentIdentifier queryDictionary secure escapeHTML", [oneOf(...ACTIONS, "fragmentIdentifier")]),
  builtin("WOImage", `${RESOURCE} width height alt border align`, [oneOf("filename", "src", "data")]),
  builtin("WOImageButton", `action actionClass directActionName name ${RESOURCE} imageMapFile disabled x y disabledFilename value`, [oneOf("filename", "src", "data")]),
  builtin("WOJavaScript", "scriptFile scriptString scriptSource hideInComment filename framework", [oneOf("scriptFile", "scriptString", "scriptSource", "filename")]),
  builtin("WOKeyValueConditional", "key! value! negate"),
  builtin("WOMetaRefresh", "seconds! action pageName href directActionName actionClass", [oneOf("action", "pageName", "href", "directActionName")]),
  builtin("WONestedList", "list! item! sublist! index level isOrdered selection action value displayString escapeHTML"),
  builtin("WOPasswordField", "value! name disabled size maxlength"),
  builtin("WOPopUpButton", "list! item displayString value selection selectedValue noSelectionString name disabled escapeHTML"),
  builtin("WORadioButton", "checked selection value name disabled", [oneOf("checked", "selection")]),
  builtin("WORadioButtonList", "list! item index selection prefix suffix displayString value name disabled escapeHTML"),
  builtin("WORepetition", "list count item index identifier checkHashCodes", [oneOf("list", "count")]),
  builtin("WOResetButton", "value name disabled"),
  builtin("WOResourceURL", "filename framework data mimeType key", [oneOf("filename", "data")]),
  builtin("WOString", "value! dateformat numberformat formatter escapeHTML valueWhenEmpty"),
  builtin("WOSubmitButton", "action actionClass directActionName value name disabled"),
  builtin("WOSwitchComponent", "WOComponentName!"),
  builtin("WOText", "value! name disabled cols rows formatter dateformat numberformat escapeHTML"),
  builtin("WOTextField", "value! name disabled formatter dateformat numberformat size maxlength"),
  builtin("WOVBScript", "scriptFile scriptString scriptSource hideInComment", [oneOf("scriptFile", "scriptString", "scriptSource")]),
  builtin("WOXMLNode", "elementName!"),
];

const BUILTIN_BY_NAME = new Map(BUILTIN_ELEMENTS.map((item) => [item.name, item]));

export function builtinElement(name: string): ElementDefinition | undefined {
  return BUILTIN_BY_NAME.get(resolveTagClassName(name));
}

/** Parses an .api file. Returns undefined when it holds no <wo> definition. */
export function parseApi(text: string, source = ""): ElementDefinition | undefined {
  const root = parseXml(text.replace(/<!--[\s\S]*?-->/g, ""));
  const wo = findFirst(root, "wo");
  if (!wo) {
    return undefined;
  }
  const fallback = source ? path.basename(source).replace(/\.api$/i, "") : "";
  const bindings: BindingDefinition[] = [];
  const validations: Validation[] = [];
  for (const child of wo.children) {
    if (child.tag === "binding" && child.attrs.name) {
      bindings.push({
        name: child.attrs.name,
        required: /^(yes|true)$/i.test(child.attrs.required ?? ""),
        defaults: child.attrs.defaults,
      });
    } else if (child.tag === "validation") {
      const conditions = child.children.map(toCondition).filter((item): item is Condition => item !== undefined);
      if (conditions.length > 0) {
        validations.push({
          message: child.attrs.message ?? "Invalid bindings",
          condition: conditions.length === 1 ? conditions[0] : { op: "and", children: conditions },
        });
      }
    }
  }
  // The file name names the element; the class attribute is often stale (for example "Main.java").
  const fromClass = (wo.attrs.class ?? "").replace(/\.java$/, "").split(".").pop() ?? "";
  return { name: fallback || fromClass, bindings, validations, source };
}

export function readApi(file: string): ElementDefinition | undefined {
  try {
    return parseApi(fs.readFileSync(file, "utf8"), file);
  } catch {
    return undefined;
  }
}

/** Messages of every validation the given bindings break, including required bindings that are missing. */
export function validate(definition: ElementDefinition, bound: Map<string, BoundValue>): string[] {
  const messages: string[] = [];
  for (const binding of definition.bindings) {
    if (binding.required && !bound.has(binding.name)) {
      messages.push(`Missing required binding '${binding.name}'`);
    }
  }
  for (const validation of definition.validations) {
    if (holds(validation.condition, bound)) {
      messages.push(validation.message);
    }
  }
  return messages;
}

function holds(condition: Condition, bound: Map<string, BoundValue>): boolean {
  switch (condition.op) {
    case "and":
      return condition.children.every((child) => holds(child, bound));
    case "or":
      return condition.children.some((child) => holds(child, bound));
    case "not":
      return !condition.children.every((child) => holds(child, bound));
    case "bound":
      return bound.has(condition.name);
    case "unbound":
      return !bound.has(condition.name);
    case "unsettable":
      return bound.has(condition.name) && !bound.get(condition.name)!.settable;
    case "settable":
      return bound.get(condition.name)?.settable === true;
    // Whether a key path can be read is not known here, so these never trigger.
    case "gettable":
    case "ungettable":
      return false;
  }
}

interface XmlNode {
  tag: string;
  attrs: Record<string, string>;
  children: XmlNode[];
}

function toCondition(node: XmlNode): Condition | undefined {
  switch (node.tag) {
    case "and":
    case "or":
    case "not": {
      const children = node.children.map(toCondition).filter((item): item is Condition => item !== undefined);
      return { op: node.tag, children };
    }
    case "bound":
    case "unbound":
    case "settable":
    case "unsettable":
    case "gettable":
    case "ungettable":
      return node.attrs.name ? { op: node.tag, name: node.attrs.name } : undefined;
    default:
      return undefined;
  }
}

function parseXml(text: string): XmlNode {
  const root: XmlNode = { tag: "#root", attrs: {}, children: [] };
  const stack: XmlNode[] = [root];
  const tagRe = /<(\/?)([A-Za-z_][\w:.-]*)([^>]*?)(\/?)>/g;
  let match: RegExpExecArray | null;
  while ((match = tagRe.exec(text))) {
    const [, closing, tag, rawAttrs, selfClosing] = match;
    if (closing) {
      const at = stack.map((item) => item.tag).lastIndexOf(tag);
      if (at > 0) {
        stack.length = at;
      }
      continue;
    }
    const attrs: Record<string, string> = {};
    const attrRe = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let attr: RegExpExecArray | null;
    while ((attr = attrRe.exec(rawAttrs))) {
      attrs[attr[1]] = decodeEntities(attr[2] ?? attr[3] ?? "");
    }
    const node: XmlNode = { tag, attrs, children: [] };
    stack[stack.length - 1].children.push(node);
    if (!selfClosing) {
      stack.push(node);
    }
  }
  return root;
}

function findFirst(node: XmlNode, tag: string): XmlNode | undefined {
  for (const child of node.children) {
    if (child.tag === tag) {
      return child;
    }
    const nested = findFirst(child, tag);
    if (nested) {
      return nested;
    }
  }
  return undefined;
}

function decodeEntities(value: string): string {
  return value
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}
