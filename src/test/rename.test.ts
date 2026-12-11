import * as assert from "assert";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as vscode from "vscode";
import { buildIndex } from "../navigation/componentIndex";
import { fallbackJavaRename, planComponentRename, renameDeclaration, TextEdit } from "../refactor/rename";

const fixtures = path.resolve(__dirname, "../../src/test/fixtures");
const components = path.join(fixtures, "navigation", "app", "Components");
const wod = path.join(components, "Main.wo", "Main.wod");
const html = path.join(components, "Main.wo", "Main.html");

function described(edits: TextEdit[]): string[] {
  return edits.map((edit) => {
    const text = fs.readFileSync(edit.file, "utf8");
    return `${path.basename(edit.file)}:${text.slice(edit.range.start, edit.range.end)}->${edit.text}`;
  });
}

suite("Renaming", () => {
  test("a WOD declaration renames its HTML webobject names", () => {
    const index = buildIndex([fixtures]);
    const text = fs.readFileSync(wod, "utf8");
    const edits = renameDeclaration(index, wod, text, text.indexOf("Greeting") + 2, "Welcome");
    assert.deepStrictEqual(described(edits), ["Main.wod:Greeting->Welcome", "Main.html:Greeting->Welcome"]);
  });

  test("an HTML webobject name renames the declaration", () => {
    const index = buildIndex([fixtures]);
    const text = fs.readFileSync(html, "utf8");
    const edits = renameDeclaration(index, html, text, text.indexOf("PageTitle") + 1, "Heading");
    assert.deepStrictEqual(described(edits), ["Main.wod:PageTitle->Heading", "Main.html:PageTitle->Heading"]);
    assert.throws(() => renameDeclaration(index, html, text, text.indexOf("PageTitle") + 1, "Greeting"), /already declares/);
    assert.throws(() => renameDeclaration(index, html, text, text.indexOf("PageTitle") + 1, "bad name"), /not a valid/);
  });

  test("a component rename plans files, WOD types, inline tags, and the .api class", () => {
    const index = buildIndex([fixtures]);
    const component = index.components.find((item) => item.name === "PersonCard" && item.dir.startsWith(components))!;
    const plan = planComponentRename(index, component, "ContactCard");
    assert.deepStrictEqual(described(plan.edits).sort(), [
      "Main.html:PersonCard->ContactCard",
      "Main.wod:PersonCard->ContactCard",
      "PersonCard.api:PersonCard->ContactCard",
    ]);
    const bundle = path.join(components, "PersonCard.wo");
    assert.deepStrictEqual(plan.renames, [
      { from: path.join(bundle, "PersonCard.api"), to: path.join(bundle, "ContactCard.api") },
      { from: path.join(bundle, "PersonCard.html"), to: path.join(bundle, "ContactCard.html") },
      { from: path.join(bundle, "PersonCard.wod"), to: path.join(bundle, "ContactCard.wod") },
      { from: bundle, to: path.join(components, "ContactCard.wo") },
    ]);
    assert.ok(plan.javaFile?.endsWith("PersonCard.java"));
    assert.throws(() => planComponentRename(index, component, "Main"), /already exists/);
  });

  test("without Java support the class file gets the declaration, constructors, and .class edits", () => {
    const text = "public class Card extends WOComponent {\n  public Card(WOContext c) { super(c); }\n  Object o = Card.class;\n  String s = \"Card\";\n}\n";
    const result = fallbackJavaRename("/x/Card.java", text, "Card", "Tile");
    let out = text;
    for (const edit of [...result.edits].sort((a, b) => b.range.start - a.range.start)) {
      out = out.slice(0, edit.range.start) + edit.text + out.slice(edit.range.end);
    }
    assert.strictEqual(out, "public class Tile extends WOComponent {\n  public Tile(WOContext c) { super(c); }\n  Object o = Tile.class;\n  String s = \"Card\";\n}\n");
    assert.deepStrictEqual(result.rename, { from: "/x/Card.java", to: path.normalize("/x/Tile.java") });
  });

  test("F2 on a declaration name renames through the editor", async () => {
    const extension = vscode.extensions.getExtension("marc-bq.webobjects-tools");
    await extension?.activate();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wolips-rename-"));
    const bundle = path.join(dir, "Card.wo");
    fs.mkdirSync(bundle);
    fs.writeFileSync(path.join(bundle, "Card.html"), '<webobject name="Title"></webobject>\n');
    fs.writeFileSync(path.join(bundle, "Card.wod"), "Title : WOString {\n\tvalue = title;\n}\n");
    const document = await vscode.workspace.openTextDocument(path.join(bundle, "Card.wod"));
    const edit = await vscode.commands.executeCommand<vscode.WorkspaceEdit>(
      "vscode.executeDocumentRenameProvider",
      document.uri,
      new vscode.Position(0, 2),
      "Heading",
    );
    assert.deepStrictEqual(
      edit.entries().map(([uri, edits]) => `${path.basename(uri.fsPath)}:${edits.map((item) => item.newText).join(",")}`).sort(),
      ["Card.html:Heading", "Card.wod:Heading"],
    );
  });
});
