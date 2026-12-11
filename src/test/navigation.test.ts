import * as assert from "assert";
import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";
import { buildIndex, javaForComponent, componentForFile } from "../navigation/componentIndex";
import { resolveDefinition, TargetLocation } from "../navigation/resolve";
import { findBindingUsages } from "../navigation/usages";
import { completeKeyPath } from "../navigation/completion";
import { parseJava } from "../navigation/javaParser";

const fixtures = path.resolve(__dirname, "../../src/test/fixtures");
const root = path.join(fixtures, "navigation");

function read(file: string): string {
  return fs.readFileSync(file, "utf8");
}

function offsetOf(text: string, needle: string, from = 0): number {
  const index = text.indexOf(needle, from);
  assert.ok(index >= 0, `expected ${JSON.stringify(needle)}`);
  return index;
}

function define(file: string, needle: string, from = 0): TargetLocation[] {
  const text = read(file);
  const index = buildIndex([fixtures]);
  return resolveDefinition(index, file, text, offsetOf(text, needle, from) + 1);
}

function snippet(hit: TargetLocation): string {
  return read(hit.file).slice(hit.range.start, hit.range.end);
}

suite("Component navigation", () => {
  const html = path.join(root, "app", "Components", "Main.wo", "Main.html");
  const wod = path.join(root, "app", "Components", "Main.wo", "Main.wod");
  const mainJava = path.join(root, "app", "Sources", "Main.java");

  test("indexes .wo bundles and sibling Java by simple name", () => {
    const index = buildIndex([fixtures]);
    const component = index.components.find((item) => item.dir === path.join(root, "app", "Components", "Main.wo"));
    assert.ok(component, "Main.wo should be indexed");
    assert.strictEqual(component?.name, "Main");
    assert.ok(component?.wod?.endsWith("Main.wod"));
    assert.ok(component?.html.some((item) => item.endsWith("Main.html")));
    const java = javaForComponent(index, component!);
    assert.ok(java, "Main.java should be associated by simple name");
    assert.strictEqual(path.basename(java!.file), "Main.java");
    assert.ok(java!.file.includes(`${path.sep}app${path.sep}`));
    assert.strictEqual(componentForFile(index, html)?.name, "Main");
  });

  test("HTML webobject name opens the WOD declaration", () => {
    const hits = define(html, "PageTitle");
    assert.strictEqual(hits.length, 1);
    assert.ok(hits[0].file.endsWith("Main.wod"));
    assert.strictEqual(snippet(hits[0]), "PageTitle");
  });

  test("unquoted HTML webobject name opens the WOD declaration", () => {
    const hits = define(html, "Greeting");
    assert.ok(hits[0]?.file.endsWith("Main.wod"));
    assert.strictEqual(snippet(hits[0]), "Greeting");
  });

  test("WOD declaration name returns to the HTML webobject", () => {
    const text = read(wod);
    const hits = define(wod, "PageTitle");
    assert.ok(hits.length >= 1);
    assert.ok(hits[0].file.endsWith("Main.html"));
    assert.strictEqual(snippet(hits[0]), "PageTitle");
    assert.ok(text.includes("PageTitle"));
  });

  test("WOD type opens the Java class when it is in the workspace", () => {
    const hits = define(wod, "WOString");
    assert.strictEqual(hits.length, 1);
    assert.ok(hits[0].file.endsWith("WOString.java"));
    assert.strictEqual(snippet(hits[0]), "WOString");

    const componentType = define(wod, "PersonCard");
    assert.ok(componentType[0]?.file.endsWith("PersonCard.java"));
    assert.strictEqual(snippet(componentType[0]), "PersonCard");
  });

  test("scroll sync skips WOD types but still resolves names and key paths", () => {
    const index = buildIndex([fixtures]);
    const wodText = read(wod);
    const at = (needle: string) => offsetOf(wodText, needle) + 1;
    const noTypes = { includeTypes: false };
    assert.deepStrictEqual(resolveDefinition(index, wod, wodText, at("WOString"), undefined, noTypes), []);
    assert.ok(resolveDefinition(index, wod, wodText, at("greeting"), undefined, noTypes)[0]?.file.endsWith("Main.java"));

    const htmlText = read(html);
    const name = resolveDefinition(index, html, htmlText, offsetOf(htmlText, "PageTitle") + 1, undefined, noTypes);
    assert.ok(name[0]?.file.endsWith("Main.wod"));
  });

  function complete(file: string, text: string, offset: number) {
    return completeKeyPath(buildIndex([fixtures]), file, text, offset);
  }

  function keys(file: string, text: string, offset: number): string[] {
    return complete(file, text, offset)?.items.map((item) => item.key) ?? [];
  }

  test("WOD binding value completes component and superclass keys", () => {
    const text = read(wod);
    const at = offsetOf(text, "value = greeting") + "value = gre".length;
    const result = complete(wod, text, at);
    assert.ok(result);
    assert.strictEqual(text.slice(result!.range.start, result!.range.end), "gre");
    const found = result!.items.map((item) => item.key);
    for (const key of ["greeting", "showDetails", "items", "user", "sessionName", "sessionStyle", "currentItem"]) {
      assert.ok(found.includes(key), `missing ${key} in ${found.join(", ")}`);
    }
    assert.ok(!found.includes("save"), "void methods are not readable keys");
    assert.ok(!found.includes("getSessionName"), "getters complete as their KVC key");
    const inherited = result!.items.find((item) => item.key === "sessionStyle");
    assert.strictEqual(inherited?.owner, "BasePage");
    assert.strictEqual(inherited?.depth, 1);
  });

  test("WOD nested key path completes members of the related class", () => {
    const text = read(wod);
    const at = offsetOf(text, "title = user.name") + "title = user.".length;
    assert.deepStrictEqual(keys(wod, text, at), ["name"]);
    const list = offsetOf(text, "list = items") + "list = items".length;
    const edited = `${text.slice(0, list)}.${text.slice(list)}`;
    assert.deepStrictEqual(keys(wod, edited, list + 1), ["label"]);
  });

  test("WOD completion stays out of names, types, strings, and unknown paths", () => {
    const text = read(wod);
    assert.strictEqual(complete(wod, text, offsetOf(text, "Greeting") + 3), undefined);
    assert.strictEqual(complete(wod, text, offsetOf(text, "WOString") + 3), undefined);
    assert.strictEqual(complete(wod, text, offsetOf(text, '"Guest"') + 3), undefined);
    const at = offsetOf(text, "title = user.name") + "title = ".length;
    const edited = `${text.slice(0, at)}nobody.${text.slice(at)}`;
    assert.strictEqual(complete(wod, edited, at + "nobody.".length), undefined);
  });

  test("HTML dollar and bracket bindings complete keys", () => {
    const text = read(html);
    const dollar = offsetOf(text, "$greeting") + "$gr".length;
    assert.ok(keys(html, text, dollar).includes("greeting"));
    const nested = offsetOf(text, "$user.name") + "$user.".length;
    assert.deepStrictEqual(keys(html, text, nested), ["name"]);
    const tag = offsetOf(text, '<wo:str value="$greeting" />');
    const bracket = `${text.slice(0, tag)}<wo:str value="[us" />${text.slice(tag)}`;
    assert.ok(keys(html, bracket, tag + '<wo:str value="[us'.length).includes("user"));
  });

  test("HTML completion ignores text, plain attributes, and parent bindings", () => {
    const text = read(html);
    assert.strictEqual(complete(html, text, offsetOf(text, "ordinary html") + 4), undefined);
    assert.strictEqual(complete(html, text, offsetOf(text, '"plain"') + 3), undefined);
    assert.strictEqual(complete(html, text, offsetOf(text, "^parentTitle") + 3), undefined);
  });

  test("completion provider offers key paths in the editor", async () => {
    const extension = vscode.extensions.getExtension("marc-bq.webobjects-tools");
    await extension?.activate();
    const document = await vscode.workspace.openTextDocument(wod);
    const at = offsetOf(document.getText(), "title = user.name") + "title = user.".length;
    const list = await vscode.commands.executeCommand<vscode.CompletionList>(
      "vscode.executeCompletionItemProvider",
      document.uri,
      document.positionAt(at),
    );
    const labels = list.items.map((item) => (typeof item.label === "string" ? item.label : item.label.label));
    assert.ok(labels.includes("name"), labels.join(", "));
  });

  test("WOD key path opens the Java member", () => {
    const hits = define(wod, "greeting");
    assert.ok(hits[0]?.file.endsWith("Main.java"), hits[0]?.file);
    assert.strictEqual(snippet(hits[0]), "greeting");
  });

  test("WOD binding key opens the Java member of its key path", () => {
    const text = read(wod);
    const keyAt = text.indexOf("condition = showDetails");
    const hits = define(wod, "condition", keyAt);
    assert.ok(hits[0]?.file.endsWith("Main.java"));
    assert.strictEqual(snippet(hits[0]), "showDetails");
  });

  test("nested WOD key path opens the member on the related class", () => {
    const text = read(wod);
    const nameAt = text.indexOf("user.name");
    const hits = define(wod, "name", nameAt);
    assert.ok(hits[0]?.file.endsWith("User.java"), hits[0]?.file);
    assert.ok(snippet(hits[0]) === "getName" || snippet(hits[0]) === "name");
  });

  test("inherited key path opens the superclass member", () => {
    const hits = define(wod, "sessionStyle");
    assert.ok(hits[0]?.file.endsWith("BasePage.java"), hits[0]?.file);
    assert.strictEqual(snippet(hits[0]), "sessionStyle");
  });

  test("HTML dollar binding opens the Java member", () => {
    const hits = define(html, "$greeting");
    assert.ok(hits[0]?.file.endsWith("Main.java"), hits[0]?.file);
    assert.strictEqual(snippet(hits[0]), "greeting");
  });

  test("HTML wo: attribute opens the Java member", () => {
    const text = read(html);
    const hits = define(html, "$showDetails", text.indexOf("condition"));
    assert.ok(hits[0]?.file.endsWith("Main.java"));
    assert.strictEqual(snippet(hits[0]), "showDetails");
  });

  test("HTML getter binding opens the accessor", () => {
    const hits = define(html, "$sessionName");
    assert.ok(hits[0]?.file.endsWith("Main.java"));
    assert.strictEqual(snippet(hits[0]), "getSessionName");
  });

  test("repeated component names stay in the nearer module", () => {
    const modA = path.join(root, "modA", "Components", "Main.wo", "Main.wod");
    const hits = define(modA, "moduleTitle");
    assert.ok(hits[0]?.file.includes(`${path.sep}modA${path.sep}`), hits[0]?.file);
    assert.strictEqual(snippet(hits[0]), "moduleTitle");

    const modB = path.join(root, "modB", "Components", "Main.wo", "Main.wod");
    const other = define(modB, "moduleTitle");
    assert.ok(other[0]?.file.includes(`${path.sep}modB${path.sep}`), other[0]?.file);
  });

  test("Java member usages include HTML and WOD bindings", () => {
    const index = buildIndex([fixtures]);
    const text = read(mainJava);
    const classes = parseJava(text);
    const greeting = classes[0].members.find((item) => item.name === "greeting");
    assert.ok(greeting);
    const hits = findBindingUsages(index, mainJava, text, greeting!.nameRange.start);
    assert.ok(hits.some((hit) => hit.file.endsWith("Main.wod") && snippet(hit) === "greeting"));
    assert.ok(hits.some((hit) => hit.file.endsWith("Main.html") && snippet(hit) === "greeting"));
  });

  test("definition provider resolves HTML names through the editor command", async () => {
    const extension = vscode.extensions.getExtension("marc-bq.webobjects-tools");
    await extension?.activate();
    const document = await vscode.workspace.openTextDocument(html);
    const position = document.positionAt(offsetOf(document.getText(), "PageTitle") + 1);
    const locations = await vscode.commands.executeCommand<vscode.Location[]>(
      "vscode.executeDefinitionProvider",
      document.uri,
      position,
    );
    assert.ok(locations && locations.length > 0, "definition provider should return the WOD declaration");
    assert.ok(locations[0].uri.fsPath.endsWith("Main.wod"));
  });

  test("registers reverse navigation commands", async () => {
    const extension = vscode.extensions.getExtension("marc-bq.webobjects-tools");
    await extension?.activate();
    const commands = await vscode.commands.getCommands(true);
    assert.ok(commands.includes("wolips.showBindingUsages"));
    assert.ok(commands.includes("wolips.goToTemplate"));
    assert.ok(commands.includes("wolips.goToJava"));
  });
});
