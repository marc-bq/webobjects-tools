import * as assert from "assert";
import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";
import { buildIndex } from "../navigation/componentIndex";
import { analyzeFile, Problem } from "../navigation/diagnostics";

const fixtures = path.resolve(__dirname, "../../src/test/fixtures");
const root = path.join(fixtures, "navigation");
const wod = path.join(root, "app", "Components", "Main.wo", "Main.wod");
const html = path.join(root, "app", "Components", "Main.wo", "Main.html");

function problems(file: string, text = fs.readFileSync(file, "utf8")): Array<Problem & { text: string }> {
  const index = buildIndex([fixtures]);
  return analyzeFile(index, file, text, (other) => (other === file ? text : fs.readFileSync(other, "utf8"))).map(
    (problem) => ({ ...problem, text: text.slice(problem.range.start, problem.range.end) }),
  );
}

function edit(file: string, from: string, to: string): string {
  const text = fs.readFileSync(file, "utf8");
  assert.ok(text.includes(from), from);
  return text.replace(from, to);
}

suite("Diagnostics", () => {
  test("the WOD fixture reports only real problems", () => {
    const found = problems(wod).map((item) => `${item.code}:${item.text}`);
    assert.deepStrictEqual(found.sort(), [
      "unknown-key:currentIndex",
      "unused-declaration:Nested",
      "unused-declaration:PersonBlock",
    ]);
  });

  test("the HTML fixture has no problems", () => {
    assert.deepStrictEqual(problems(html).map((item) => item.message), []);
  });

  test("a webobject name without a declaration is an error", () => {
    const text = edit(html, 'name="PageTitle"', 'name="Missing"');
    const found = problems(html, text).find((item) => item.code === "missing-declaration");
    assert.strictEqual(found?.text, "Missing");
    assert.strictEqual(found?.severity, "error");
    assert.strictEqual(found?.message, "No declaration 'Missing' in Main.wod");
  });

  test("duplicate declarations are errors", () => {
    const text = edit(wod, "Inherited : WOString", "Greeting : WOString");
    assert.ok(problems(wod, text).some((item) => item.code === "duplicate-declaration" && item.text === "Greeting"));
  });

  test("missing required bindings are reported in WOD and inline tags", () => {
    const wodText = edit(wod, "\tcondition = showDetails;\n", "");
    const wodProblem = problems(wod, wodText).find((item) => item.code === "invalid-bindings");
    assert.strictEqual(wodProblem?.text, "ShowDetails");
    assert.strictEqual(wodProblem?.message, "WOConditional: Missing required binding 'condition'");

    const htmlText = edit(html, '<wo:if condition="$showDetails">', "<wo:if>");
    const htmlProblem = problems(html, htmlText).find((item) => item.code === "invalid-bindings");
    assert.strictEqual(htmlProblem?.text, "if");

    const apiText = edit(html, '<wo:PersonCard title="$user.name" />', '<wo:PersonCard title="$user.name" showPhoto="$true" />');
    const apiProblem = problems(html, apiText).find((item) => item.code === "invalid-bindings");
    assert.strictEqual(apiProblem?.message, "PersonCard: 'person' must be bound when 'showPhoto' is bound");
  });

  test("namespaced attributes bind the plain key", () => {
    const text = edit(html, '<wo:str value="$greeting" />', '<wo:str loc:value="greeting.key" />');
    assert.deepStrictEqual(problems(html, text), []);
  });

  test("unknown keys are reported on the failing segment", () => {
    const text = edit(html, '"$user.name"', '"$user.nmae"');
    const found = problems(html, text).find((item) => item.code === "unknown-key");
    assert.strictEqual(found?.text, "nmae");
    assert.strictEqual(found?.message, "Unknown key 'nmae' on User");
  });

  test("key paths are not reported past collections, literals, helpers, or operators", () => {
    const wodText = edit(wod, "list = items;", "list = items.whatever;");
    assert.ok(!problems(wod, wodText).some((item) => item.text === "whatever"));
    const htmlText = edit(html, '<wo:str value="$greeting" />', '<wo:str value="$greeting|reverse" /><wo:WOImage filename="btn_del.png" /><wo:str value="$items.@count" />');
    assert.deepStrictEqual(problems(html, htmlText), []);
  });

  test("problems appear in the editor for an open component file", async () => {
    const extension = vscode.extensions.getExtension("marc-bq.webobjects-tools");
    await extension?.activate();
    const document = await vscode.workspace.openTextDocument(wod);
    let diagnostics: vscode.Diagnostic[] = [];
    for (let i = 0; i < 50 && diagnostics.length === 0; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      diagnostics = vscode.languages.getDiagnostics(document.uri);
    }
    assert.ok(diagnostics.some((item) => item.source === "WOLips" && item.message.includes("currentIndex")));
  });
});
