import * as assert from "assert";
import * as fs from "fs";
import * as path from "path";
import { buildIndex } from "../navigation/componentIndex";
import { completeBindingKey, completeElementType } from "../navigation/completion";
import { elementDefinitionFor } from "../navigation/elementLookup";
import { BoundValue, builtinElement, parseApi, validate } from "../navigation/elements";

const fixtures = path.resolve(__dirname, "../../src/test/fixtures");
const root = path.join(fixtures, "navigation");
const wod = path.join(root, "app", "Components", "Main.wo", "Main.wod");
const html = path.join(root, "app", "Components", "Main.wo", "Main.html");

function bound(...names: string[]): Map<string, BoundValue> {
  return new Map(names.map((name) => [name, { settable: true }]));
}

function insert(file: string, needle: string, snippet: string): { text: string; offset: number } {
  const text = fs.readFileSync(file, "utf8");
  const at = text.indexOf(needle);
  assert.ok(at >= 0, needle);
  return { text: text.slice(0, at) + snippet + text.slice(at), offset: at + snippet.length };
}

suite("Element definitions", () => {
  test("built-in elements carry required bindings and one-of rules", () => {
    const conditional = builtinElement("WOConditional")!;
    assert.deepStrictEqual(validate(conditional, bound()), ["Missing required binding 'condition'"]);
    assert.deepStrictEqual(validate(conditional, bound("condition")), []);
    const link = builtinElement("link")!;
    assert.strictEqual(link.name, "WOHyperlink");
    assert.strictEqual(validate(link, bound("string")).length, 1);
    assert.deepStrictEqual(validate(link, bound("action")), []);
    assert.deepStrictEqual(validate(builtinElement("WORepetition")!, bound("count")), []);
  });

  test(".api files give bindings, required flags, and validations", () => {
    const definition = parseApi(
      fs.readFileSync(path.join(root, "app", "Components", "PersonCard.wo", "PersonCard.api"), "utf8"),
    )!;
    assert.strictEqual(definition.name, "PersonCard");
    assert.deepStrictEqual(definition.bindings.map((item) => item.name), ["title", "person", "showPhoto"]);
    assert.ok(definition.bindings[0].required);
    assert.strictEqual(definition.bindings[2].defaults, "Boolean");
    assert.deepStrictEqual(validate(definition, bound("title")), []);
    assert.deepStrictEqual(validate(definition, bound("title", "showPhoto")), [
      "'person' must be bound when 'showPhoto' is bound",
    ]);
  });

  test("unsettable and not conditions follow the .api semantics", () => {
    const definition = parseApi(`<wodefinitions><wo class="X">
      <binding name="value"/>
      <validation message="value must be settable"><unsettable name="value"/></validation>
      <validation message="value is needed"><not><bound name="value"/></not></validation>
    </wo></wodefinitions>`)!;
    assert.deepStrictEqual(validate(definition, new Map([["value", { settable: false }]])), ["value must be settable"]);
    assert.deepStrictEqual(validate(definition, new Map([["value", { settable: true }]])), []);
    assert.deepStrictEqual(validate(definition, new Map()), ["value is needed"]);
  });

  test("lookup prefers workspace .api, then built-ins, then Java setters", () => {
    const index = buildIndex([fixtures]);
    assert.ok(elementDefinitionFor(index, "PersonCard", wod)?.source.endsWith("PersonCard.api"));
    assert.strictEqual(elementDefinitionFor(index, "str", html)?.source, "builtin");
    const main = elementDefinitionFor(index, "Main", wod);
    assert.ok(main?.source.endsWith("Main.java"));
    assert.ok(main?.bindings.some((item) => item.name === "user"));
    assert.strictEqual(elementDefinitionFor(index, "Unknown", wod), undefined);
  });
});

suite("Element completion", () => {
  test("WOD declaration type completes built-in and workspace elements", () => {
    const index = buildIndex([fixtures]);
    const { text, offset } = insert(wod, "PageTitle :", "Fresh : WOCond");
    const result = completeElementType(index, wod, text.replace("Fresh : WOCond", "Fresh : WOCond\n"), offset);
    assert.ok(result);
    assert.strictEqual(text.slice(result!.range.start, offset), "WOCond");
    const names = result!.items.map((item) => item.name);
    assert.ok(names.includes("WOConditional"));
    assert.ok(names.includes("PersonCard"));
    assert.ok(!names.includes("str"), "aliases are for inline tags only");
  });

  test("HTML wo: tag completes elements and Wonder shortcuts", () => {
    const index = buildIndex([fixtures]);
    const { text, offset } = insert(html, "<p>", "<wo:st");
    const result = completeElementType(index, html, text, offset);
    assert.strictEqual(text.slice(result!.range.start, offset), "st");
    const str = result!.items.find((item) => item.name === "str");
    assert.strictEqual(str?.aliasOf, "WOString");
    assert.ok(result!.items.some((item) => item.name === "WOString"));
  });

  test("WOD binding keys skip keys that are already bound", () => {
    const index = buildIndex([fixtures]);
    const original = fs.readFileSync(wod, "utf8");
    const at = original.indexOf("\tnegate = YES;");
    const text = `${original.slice(0, at)}\tne${original.slice(at + "\tnegate = YES;".length)}`;
    const offset = at + "\tne".length;
    const result = completeBindingKey(index, wod, text, offset);
    assert.ok(result);
    assert.strictEqual(result!.element, "WOConditional");
    assert.strictEqual(result!.style, "wod");
    const names = result!.items.map((item) => item.name);
    assert.ok(!names.includes("condition"), names.join(", "));
    assert.ok(names.includes("negate"), names.join(", "));
    assert.strictEqual(text.slice(result!.range.start, offset), "ne");
  });

  test("HTML wo: tag completes binding keys from the .api", () => {
    const index = buildIndex([fixtures]);
    const { text, offset } = insert(html, " />\n    </wo:loop>", " sh");
    const result = completeBindingKey(index, html, text, offset);
    assert.ok(result);
    assert.strictEqual(result!.element, "PersonCard");
    assert.deepStrictEqual(result!.items.map((item) => item.name), ["person", "showPhoto"]);
  });

  test("binding keys are not offered inside attribute values or outside wo: tags", () => {
    const index = buildIndex([fixtures]);
    const text = fs.readFileSync(html, "utf8");
    const inValue = text.indexOf('$greeting" />') + 3;
    assert.strictEqual(completeBindingKey(index, html, text, inValue), undefined);
    const plain = text.indexOf('class="plain"');
    assert.strictEqual(completeBindingKey(index, html, text, plain), undefined);
  });
});
