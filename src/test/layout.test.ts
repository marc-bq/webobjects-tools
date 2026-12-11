import * as assert from "assert";
import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";
import { buildIndex, javaForComponent } from "../navigation/componentIndex";
import { filesForComponent, findComponent } from "../layout/files";
import {
  BUILTIN_PRESETS,
  choosePresetId,
  planLayout,
  presetFromOpenGroups,
  resolvePresets,
} from "../layout/presets";

const fixtures = path.resolve(__dirname, "../../src/test/fixtures");
const root = path.join(fixtures, "navigation");

suite("Component layout", () => {
  test("default preset places HTML over WOD and Java on the right", () => {
    const planned = planLayout("default", BUILTIN_PRESETS.default, {
      html: "/c/Main.html",
      wod: "/c/Main.wod",
      java: "/s/Main.java",
    });
    assert.ok(planned);
    assert.strictEqual(planned!.editorLayout.orientation, 0);
    assert.strictEqual(planned!.leaves.length, 3);
    assert.deepStrictEqual(planned!.leaves.map((leaf) => leaf.roles), [["html"], ["wod"], ["java"]]);
    assert.deepStrictEqual(planned!.editorLayout.groups, [
      { size: 0.55, groups: [{ size: 0.72 }, { size: 0.28 }] },
      { size: 0.45 },
    ]);
  });

  test("missing WOD still opens HTML and Java", () => {
    const planned = planLayout("default", BUILTIN_PRESETS.default, {
      html: "/c/InlineOnly.html",
      java: "/s/InlineOnly.java",
    });
    assert.ok(planned);
    assert.deepStrictEqual(planned!.leaves.map((leaf) => leaf.roles), [["html"], ["java"]]);
    assert.strictEqual(planned!.leaves.some((leaf) => leaf.roles.includes("wod")), false);
  });

  test("missing Java still opens HTML and WOD", () => {
    const planned = planLayout("default", BUILTIN_PRESETS.default, {
      html: "/c/Main.html",
      wod: "/c/Main.wod",
    });
    assert.ok(planned);
    assert.deepStrictEqual(planned!.leaves.map((leaf) => leaf.roles), [["html"], ["wod"]]);
  });

  test("user presets merge over built-ins and invalid presets are ignored", () => {
    const presets = resolvePresets({
      "html-java": {
        label: "Custom HTML and Java",
        orientation: "vertical",
        groups: [{ role: "java" }, { role: "html" }],
      },
      broken: { label: "no groups" },
    });
    assert.strictEqual(presets["html-java"].label, "Custom HTML and Java");
    assert.strictEqual(presets.broken, undefined);
    assert.ok(presets.default);
  });

  test("last preset is remembered when it still exists", () => {
    const presets = resolvePresets({});
    assert.strictEqual(
      choosePresetId({
        activePreset: "default",
        rememberLast: true,
        lastPreset: "java-left",
        presets,
      }),
      "java-left",
    );
    assert.strictEqual(
      choosePresetId({
        activePreset: "stacked",
        rememberLast: false,
        lastPreset: "java-left",
        presets,
      }),
      "stacked",
    );
    assert.strictEqual(
      choosePresetId({
        activePreset: "missing",
        rememberLast: true,
        lastPreset: "gone",
        presets,
      }),
      "default",
    );
  });

  test("saving the default arrangement keeps HTML over WOD", () => {
    const saved = presetFromOpenGroups([["html"], ["wod"], ["java"]], BUILTIN_PRESETS.default);
    const planned = planLayout("saved", saved, {
      html: "/c/Main.html",
      wod: "/c/Main.wod",
      java: "/s/Main.java",
    });
    assert.deepStrictEqual(planned!.leaves.map((leaf) => leaf.roles), [["html"], ["wod"], ["java"]]);
    assert.ok(planned!.editorLayout.groups[0].groups);
  });

  test("inline component without a WOD is indexed and opens existing files", () => {
    const index = buildIndex([fixtures]);
    const html = path.join(root, "app", "Components", "InlineOnly.wo", "InlineOnly.html");
    const component = findComponent(index, html);
    assert.ok(component, "InlineOnly should be indexed");
    assert.strictEqual(component?.wod, undefined);
    const files = filesForComponent(index, component!);
    assert.ok(files.html?.endsWith("InlineOnly.html"));
    assert.strictEqual(files.wod, undefined);
    assert.ok(files.java?.endsWith("InlineOnly.java"));
    const planned = planLayout("default", BUILTIN_PRESETS.default, files);
    assert.deepStrictEqual(planned!.leaves.map((leaf) => leaf.roles), [["html"], ["java"]]);
  });

  test("Java for a component can live in another directory", () => {
    const index = buildIndex([fixtures]);
    const html = path.join(root, "app", "Components", "Main.wo", "Main.html");
    const component = findComponent(index, html);
    const java = javaForComponent(index, component!);
    assert.ok(java);
    assert.ok(java!.file.includes(`${path.sep}Sources${path.sep}`));
    assert.ok(!java!.file.includes(`${path.sep}Main.wo${path.sep}`));
  });

  test("opens the default component layout in editor groups", async () => {
    const extension = vscode.extensions.getExtension("marc-bq.webobjects-tools");
    await extension?.activate();
    const html = path.join(root, "app", "Components", "Main.wo", "Main.html");
    await vscode.commands.executeCommand("wolips.openComponent", vscode.Uri.file(html));
    const labels = vscode.window.tabGroups.all.flatMap((group) => group.tabs.map((tab) => tab.label));
    assert.ok(labels.some((label) => label.includes("Main.html")), `expected Main.html in ${labels.join(", ")}`);
    assert.ok(labels.some((label) => label.includes("Main.wod")), `expected Main.wod in ${labels.join(", ")}`);
    assert.ok(labels.some((label) => label.includes("Main.java")), `expected Main.java in ${labels.join(", ")}`);
    assert.ok(vscode.window.tabGroups.all.length >= 2, "component files should occupy real editor groups");
    const htmlTab = vscode.window.tabGroups.all
      .flatMap((group) => group.tabs.map((tab) => ({ group, tab })))
      .find((item) => item.tab.label.includes("Main.html"));
    const wodTab = vscode.window.tabGroups.all
      .flatMap((group) => group.tabs.map((tab) => ({ group, tab })))
      .find((item) => item.tab.label.includes("Main.wod"));
    const javaTab = vscode.window.tabGroups.all
      .flatMap((group) => group.tabs.map((tab) => ({ group, tab })))
      .find((item) => item.tab.label.includes("Main.java"));
    assert.ok(htmlTab && wodTab && javaTab);
    assert.notStrictEqual(htmlTab!.group.viewColumn, wodTab!.group.viewColumn);
    assert.notStrictEqual(htmlTab!.group.viewColumn, javaTab!.group.viewColumn);
  });

  test("opens an inline component that has no WOD", async () => {
    const extension = vscode.extensions.getExtension("marc-bq.webobjects-tools");
    await extension?.activate();
    const html = path.join(root, "app", "Components", "InlineOnly.wo", "InlineOnly.html");
    assert.ok(fs.existsSync(html));
    await vscode.commands.executeCommand("wolips.openComponent", vscode.Uri.file(html));
    const labels = vscode.window.tabGroups.all.flatMap((group) => group.tabs.map((tab) => tab.label));
    assert.ok(labels.some((label) => label.includes("InlineOnly.html")), `expected InlineOnly.html in ${labels.join(", ")}`);
    assert.ok(labels.some((label) => label.includes("InlineOnly.java")), `expected InlineOnly.java in ${labels.join(", ")}`);
  });

  test("from the Command Palette, picks a component by name", async () => {
    const extension = vscode.extensions.getExtension("marc-bq.webobjects-tools");
    await extension?.activate();
    const html = path.join(root, "app", "Components", "Main.wo", "Main.html");
    await vscode.window.showTextDocument(vscode.Uri.file(html));
    const original = vscode.window.showQuickPick;
    let offered: string[] = [];
    let current: string | undefined;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (vscode.window as any).showQuickPick = async (items: readonly vscode.QuickPickItem[]) => {
      offered = items.map((item) => item.label);
      current = items.find((item) => item.description === "current component")?.label;
      return items.find((item) => item.label.endsWith(" PersonCard"));
    };
    try {
      await vscode.commands.executeCommand("wolips.openComponent");
    } finally {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (vscode.window as any).showQuickPick = original;
    }
    assert.ok(offered.some((label) => label.endsWith(" PersonCard")), offered.join(", "));
    assert.ok(offered[0].endsWith(" Main") && current === offered[0], "the active component comes first");
    const labels = vscode.window.tabGroups.all.flatMap((group) => group.tabs.map((tab) => tab.label));
    assert.ok(labels.some((label) => label.includes("PersonCard.html")), `expected PersonCard.html in ${labels.join(", ")}`);
    assert.ok(labels.some((label) => label.includes("PersonCard.wod")), `expected PersonCard.wod in ${labels.join(", ")}`);
  });

  test("from the Command Palette, picks an EOModel by name", async () => {
    const extension = vscode.extensions.getExtension("marc-bq.webobjects-tools");
    await extension?.activate();
    await vscode.commands.executeCommand("workbench.action.closeAllEditors");
    const original = vscode.window.showQuickPick;
    let offered: string[] = [];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (vscode.window as any).showQuickPick = async (items: readonly vscode.QuickPickItem[]) => {
      offered = items.map((item) => item.label);
      return items.find((item) => item.label.endsWith(" Shop"));
    };
    try {
      await vscode.commands.executeCommand("wolips.openEOModel");
    } finally {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (vscode.window as any).showQuickPick = original;
    }
    assert.ok(offered.some((label) => label.endsWith(" Xml")), offered.join(", "));
    const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
    assert.ok(input instanceof vscode.TabInputCustom, "the model opens in the EOModel editor");
    assert.strictEqual((input as vscode.TabInputCustom).viewType, "wolips.eomodelEditor");
    assert.ok((input as vscode.TabInputCustom).uri.fsPath.includes("Shop.eomodeld"));
    await vscode.commands.executeCommand("workbench.action.closeAllEditors");
  });
});
