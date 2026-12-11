import * as assert from "assert";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as vscode from "vscode";
import { applyApiOperation } from "../api/editor";
import { conditionExpression, parseApiModel, parseExpression, writeApiModel } from "../api/apiDocument";
import { parseApi, validate } from "../navigation/elements";

const personCard = path.resolve(__dirname, "../../src/test/fixtures/navigation/app/Components/PersonCard.wo/PersonCard.api");

suite("API editor", () => {
  test("reads bindings, defaults, extra attributes, and validations", () => {
    const model = parseApiModel(fs.readFileSync(personCard, "utf8"));
    assert.strictEqual(model.className, "PersonCard");
    assert.strictEqual(model.componentContent, false);
    assert.deepStrictEqual(model.bindings.map((item) => [item.name, item.required, item.defaults]), [
      ["title", true, ""],
      ["person", false, ""],
      ["showPhoto", false, "Boolean"],
    ]);
    assert.strictEqual(model.validations[0].expression, "bound(showPhoto) && unbound(person)");
  });

  test("writes the WOLips layout and keeps what it does not show", () => {
    const text = `<?xml version="1.0"?><wodefinitions><wo class="X" wocomponentcontent="true" extra="1"><!-- note -->
      <binding name="a" passthrough="NO"/><validation message="m"><count test="&gt;1"><bound name="a"/></count></validation></wo></wodefinitions>`;
    const model = parseApiModel(text);
    assert.strictEqual(model.validations[0].expression, undefined);
    const written = writeApiModel(model);
    assert.strictEqual(
      written,
      [
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
        "<wodefinitions>",
        '\t<wo class="X" wocomponentcontent="true" extra="1">',
        "\t\t<!-- note -->",
        "",
        '\t\t<binding name="a" passthrough="NO"/>',
        "",
        '\t\t<validation message="m">',
        '\t\t\t<count test="&gt;1">',
        '\t\t\t\t<bound name="a"/>',
        "\t\t\t</count>",
        "\t\t</validation>",
        "\t</wo>",
        "</wodefinitions>",
        "",
      ].join("\n"),
    );
    assert.deepStrictEqual(parseApiModel(written), model);
  });

  test("condition expressions round trip and keep precedence", () => {
    for (const expression of ["unbound(a) && unbound(b)", "bound(a) || unbound(b) && settable(c)", "(bound(a) || bound(b)) && !unsettable(c)", "!(bound(a) && bound(b))"]) {
      assert.strictEqual(conditionExpression([parseExpression(expression)]), expression);
    }
    assert.throws(() => parseExpression("bound(a) &&"), /Empty condition|Unexpected/);
    assert.throws(() => parseExpression("maybe(a)"), /Unexpected 'maybe'/);
  });

  test("edits feed the binding checks of templates", () => {
    const model = parseApiModel(fs.readFileSync(personCard, "utf8"));
    applyApiOperation(model, { op: "addBinding", name: "size" });
    applyApiOperation(model, { op: "setRequired", index: 3, value: true });
    applyApiOperation(model, { op: "setDefaults", index: 3, value: "YES/NO" });
    applyApiOperation(model, { op: "moveBinding", index: 3, delta: -1 });
    applyApiOperation(model, { op: "addValidation", message: "title or person", expression: "unbound(title) && unbound(person)" });
    applyApiOperation(model, { op: "removeValidation", index: 0 });
    applyApiOperation(model, { op: "addJavaBindings" }, ["title", "avatar"]);
    assert.throws(() => applyApiOperation(model, { op: "addBinding", name: "title" }), /already exists/);
    assert.throws(() => applyApiOperation(model, { op: "setExpression", index: 0, value: "nonsense(" }), /Unexpected/);
    const definition = parseApi(writeApiModel(model), "PersonCard.api")!;
    assert.deepStrictEqual(definition.bindings.map((item) => `${item.name}${item.required ? "!" : ""}`), ["title!", "person", "size!", "showPhoto", "avatar"]);
    assert.deepStrictEqual(validate(definition, new Map([["size", { settable: true }]])), ["Missing required binding 'title'", "title or person"]);
    assert.ok(writeApiModel(model).includes('<binding name="size" required="YES" defaults="YES/NO"/>'));
  });

  test("opens .api files in the visual editor", async () => {
    const extension = vscode.extensions.getExtension("marc-bq.webobjects-tools");
    await extension?.activate();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wolips-api-"));
    const file = path.join(dir, "Card.api");
    fs.copyFileSync(personCard, file);
    await vscode.commands.executeCommand("wolips.editComponentApi", vscode.Uri.file(file));
    const tab = vscode.window.tabGroups.activeTabGroup.activeTab;
    assert.ok(tab?.input instanceof vscode.TabInputCustom);
    assert.strictEqual((tab.input as vscode.TabInputCustom).viewType, "wolips.apiEditor");
    await vscode.commands.executeCommand("workbench.action.closeActiveEditor");
  });
});
