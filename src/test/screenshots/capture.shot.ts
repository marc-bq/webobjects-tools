// Captures the screenshots of the store page (images/*.png) from a real editor window.
// Run with `npm run screenshots` on macOS; it is not part of `npm test`.
import * as cp from "child_process";
import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";

const root = path.resolve(__dirname, "../../..");
const demo = path.join(root, "examples", "DemoApp");
const images = path.join(root, "images");
const WIDTH = 1600;

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** This process and its parents, nearest first. */
function ancestors(pid: number): number[] {
  const result: number[] = [];
  let current = pid;
  for (let i = 0; i < 20 && current > 1; i += 1) {
    result.push(current);
    const parent = Number(cp.execFileSync("ps", ["-o", "ppid=", "-p", String(current)]).toString().trim());
    if (!parent || parent === current) {
      break;
    }
    current = parent;
  }
  return result;
}

/**
 * The window of the editor that runs this test: the nearest parent process that owns windows, and
 * only a window whose title names the demo workspace. The test runner itself may run inside another
 * editor window (with the user's own work), which must never be captured.
 */
function windowId(): number {
  const script = `ObjC.import("CoreGraphics");
const list = ObjC.castRefToObject($.CGWindowListCopyWindowInfo($.kCGWindowListOptionOnScreenOnly, 0));
const out = [];
for (let i = 0; i < list.count; i++) {
  const w = list.objectAtIndex(i);
  const name = w.objectForKey("kCGWindowName");
  out.push({ id: ObjC.unwrap(w.objectForKey("kCGWindowNumber")), pid: ObjC.unwrap(w.objectForKey("kCGWindowOwnerPID")), layer: ObjC.unwrap(w.objectForKey("kCGWindowLayer")), name: name.isNil() ? "" : ObjC.unwrap(name) });
}
JSON.stringify(out);`;
  const windows = JSON.parse(cp.execFileSync("osascript", ["-l", "JavaScript", "-e", script]).toString()) as Array<{ id: number; pid: number; layer: number; name: string }>;
  for (const pid of ancestors(process.pid)) {
    const owned = windows.filter((item) => item.pid === pid && item.layer === 0);
    if (owned.length === 0) {
      continue;
    }
    const demoWindow = owned.find((item) => item.name.includes("DemoApp"));
    if (!demoWindow) {
      throw new Error(`The nearest editor window is not the DemoApp window (titles: ${owned.map((item) => JSON.stringify(item.name)).join(", ")}); nothing captured.`);
    }
    return demoWindow.id;
  }
  throw new Error("No DemoApp window of this editor process is on screen; nothing captured.");
}

async function capture(name: string): Promise<void> {
  await vscode.commands.executeCommand("notifications.clearAll");
  await wait(1200);
  const file = path.join(images, `${name}.png`);
  cp.execFileSync("screencapture", ["-x", "-o", `-l${windowId()}`, file]);
  cp.execFileSync("sips", ["--resampleWidth", String(WIDTH), file], { stdio: "ignore" });
}

async function editorFor(file: string): Promise<vscode.TextEditor> {
  const editor = vscode.window.visibleTextEditors.find((item) => item.document.uri.fsPath === file);
  if (!editor) {
    throw new Error(`${path.basename(file)} is not visible`);
  }
  return vscode.window.showTextDocument(editor.document, { viewColumn: editor.viewColumn, preserveFocus: false });
}

/** Moves the cursor like a user would, so selection listeners see a keyboard change. */
async function placeCursor(editor: vscode.TextEditor, needle: string, extra = 0): Promise<void> {
  const at = editor.document.getText().indexOf(needle);
  const position = editor.document.positionAt(at + extra);
  editor.selection = new vscode.Selection(position.translate(0, 1), position.translate(0, 1));
  await vscode.commands.executeCommand("cursorLeft");
}

async function closeAll(): Promise<void> {
  await vscode.commands.executeCommand("workbench.action.revertAndCloseActiveEditor");
  await vscode.commands.executeCommand("workbench.action.closeAllEditors");
  await vscode.commands.executeCommand("workbench.action.closePanel");
}

suite("Store screenshots", function () {
  this.timeout(180000);

  suiteSetup(async () => {
    fs.mkdirSync(images, { recursive: true });
    const config = vscode.workspace.getConfiguration();
    const settings: Record<string, unknown> = {
      "workbench.colorTheme": "Default Dark Modern",
      "editor.fontSize": 14,
      "editor.minimap.enabled": false,
      "editor.stickyScroll.enabled": false,
      "workbench.startupEditor": "none",
      "workbench.tips.enabled": false,
      "breadcrumbs.enabled": false,
      "git.enabled": false,
      "git.openRepositoryInParentFolders": "never",
      "editor.quickSuggestions": { other: true, comments: false, strings: true },
      "wolips.componentLayout": { activePreset: "default", rememberLast: false, presets: {} },
    };
    for (const [key, value] of Object.entries(settings)) {
      await config.update(key, value, vscode.ConfigurationTarget.Global);
    }
    await vscode.extensions.getExtension("marc-bq.webobjects-tools")?.activate();
    await vscode.commands.executeCommand("workbench.action.closeAllEditors");
    // Side bars differ between editors (Cursor adds its own); close whichever exist.
    const commands = await vscode.commands.getCommands(true);
    for (const command of ["workbench.action.closeAuxiliaryBar", "workbench.action.closeSidebar"]) {
      if (commands.includes(command)) {
        await vscode.commands.executeCommand(command);
      }
    }
    await wait(2500);
  });

  test("component layout with scroll sync", async () => {
    const html = path.join(demo, "Components", "Main.wo", "Main.html");
    await vscode.commands.executeCommand("wolips.openComponent", vscode.Uri.file(html));
    await wait(1500);
    const wodEditor = await editorFor(path.join(demo, "Components", "Main.wo", "Main.wod"));
    await placeCursor(wodEditor, "currentProduct;", 3);
    await wait(500);
    const htmlEditor = await editorFor(html);
    await placeCursor(htmlEditor, '"Card"', 2);
    await capture("component-layout");
  });

  test("key path completion", async () => {
    const wod = await editorFor(path.join(demo, "Components", "Main.wo", "Main.wod"));
    const text = wod.document.getText();
    const at = wod.document.positionAt(text.indexOf("\tshowPrice = true;"));
    await wod.edit((builder) => builder.insert(at, "\tcompact = currentProduct.\n"));
    const end = wod.document.positionAt(wod.document.getText().indexOf("currentProduct.\n") + "currentProduct.".length);
    wod.selection = new vscode.Selection(end, end);
    await vscode.commands.executeCommand("editor.action.triggerSuggest");
    await wait(1200);
    await capture("completion");
    await vscode.commands.executeCommand("hideSuggestWidget");
    await vscode.commands.executeCommand("workbench.action.files.revert");
  });

  test("binding key completion in an inline tag", async () => {
    const html = await editorFor(path.join(demo, "Components", "Main.wo", "Main.html"));
    const text = html.document.getText();
    const at = html.document.positionAt(text.indexOf("  <p><webobject"));
    await html.edit((builder) => builder.insert(at, '  <wo:ProductCard product="$currentProduct" />\n'));
    const end = html.document.positionAt(html.document.getText().indexOf('$currentProduct" />') + '$currentProduct"'.length);
    html.selection = new vscode.Selection(end, end);
    await html.edit((builder) => builder.insert(end, " "));
    await vscode.commands.executeCommand("editor.action.triggerSuggest");
    await wait(1200);
    await capture("binding-completion");
    await vscode.commands.executeCommand("hideSuggestWidget");
    await vscode.commands.executeCommand("workbench.action.files.revert");
  });

  test("diagnostics", async () => {
    const wod = await editorFor(path.join(demo, "Components", "Main.wo", "Main.wod"));
    await wod.edit((builder) => {
      const text = wod.document.getText();
      const condition = text.indexOf("\tcondition = isOpen;\n");
      builder.delete(new vscode.Range(wod.document.positionAt(condition), wod.document.positionAt(condition + "\tcondition = isOpen;\n".length)));
      const item = text.indexOf("currentProduct;");
      builder.replace(new vscode.Range(wod.document.positionAt(item), wod.document.positionAt(item + "currentProduct".length)), "curentProduct");
    });
    const html = await editorFor(path.join(demo, "Components", "Main.wo", "Main.html"));
    await html.edit((builder) => {
      const at = html.document.getText().indexOf("</body>");
      builder.insert(html.document.positionAt(at), '  <webobject name="Footer"></webobject>\n');
    });
    await vscode.commands.executeCommand("workbench.actions.view.problems");
    await wait(1500);
    await capture("diagnostics");
    for (const editor of [wod, html]) {
      await vscode.window.showTextDocument(editor.document, { viewColumn: editor.viewColumn });
      await vscode.commands.executeCommand("workbench.action.files.revert");
    }
    await closeAll();
  });

  test("EOModel editor", async () => {
    await vscode.commands.executeCommand(
      "vscode.openWith",
      vscode.Uri.file(path.join(demo, "Resources", "Shop.eomodeld", "index.eomodeld")),
      "wolips.eomodelEditor",
    );
    await wait(2500);
    await capture("eomodel-editor");
    await closeAll();
  });

  test("API editor", async () => {
    await vscode.commands.executeCommand("vscode.openWith", vscode.Uri.file(path.join(demo, "Components", "ProductCard.api")), "wolips.apiEditor");
    await wait(2500);
    await capture("api-editor");
    await closeAll();
  });
});
