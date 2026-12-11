import * as assert from "assert";
import * as vscode from "vscode";

suite("WOLips extension", () => {
  test("activates cleanly", async () => {
    const extension = vscode.extensions.getExtension("marc-b.webobjects-tools");
    assert.ok(extension, "extension marc-b.webobjects-tools should be installed in the test host");
    await extension.activate();
    assert.strictEqual(extension.isActive, true);
  });

  test("registers the wod language for .wod files", async () => {
    const languages = await vscode.languages.getLanguages();
    assert.ok(languages.includes("wod"), "language id wod should be contributed");
  });
});
