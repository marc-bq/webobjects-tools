import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";
import { generateModel, optionsForModel, writeGenerated } from "./eogenerator";
import { ATTRIBUTE_FIELDS, ENTITY_FIELDS, EOModel, RELATIONSHIP_FIELDS } from "./model";

export const EOMODEL_VIEW_TYPE = "wolips.eomodelEditor";

/** Operations the webview may ask for, with the model method each one calls. */
const OPERATIONS = new Set([
  "addEntity",
  "removeEntity",
  "renameEntity",
  "setEntityField",
  "addAttribute",
  "updateAttribute",
  "setAttributeFlag",
  "renameAttribute",
  "removeAttribute",
  "addRelationship",
  "updateRelationship",
  "setRelationshipClassProperty",
  "renameRelationship",
  "removeRelationship",
]);

export function registerEOModelEditor(context: vscode.ExtensionContext): void {
  const provider: vscode.CustomReadonlyEditorProvider = {
    openCustomDocument(uri) {
      return { uri, dispose: () => undefined };
    },
    resolveCustomEditor(document, panel) {
      attachEditor(context, path.dirname(document.uri.fsPath), panel);
    },
  };
  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider(EOMODEL_VIEW_TYPE, provider, {
      webviewOptions: { retainContextWhenHidden: true },
      supportsMultipleEditorsPerDocument: false,
    }),
    vscode.commands.registerCommand("wolips.generateEOClasses", async (uri?: vscode.Uri) => {
      const dir = await modelDirFor(uri);
      if (dir) {
        await generateClasses(dir);
      }
    }),
    vscode.commands.registerCommand("wolips.openEOModel", async (uri?: vscode.Uri) => {
      // From the Command Palette there is no resource: pick a model by name.
      const dir = uri ? await modelDirFor(uri) : await pickModel(modelDirOf(vscode.window.activeTextEditor?.document.uri.fsPath));
      if (!dir) {
        return;
      }
      await vscode.commands.executeCommand("vscode.openWith", vscode.Uri.file(path.join(dir, "index.eomodeld")), EOMODEL_VIEW_TYPE);
    }),
  );
}

/** The .eomodeld directory that contains a path, if any. */
function modelDirOf(file?: string): string | undefined {
  if (!file) {
    return undefined;
  }
  const parts = file.split(path.sep);
  const at = parts.findIndex((part) => part.endsWith(".eomodeld"));
  return at >= 0 ? parts.slice(0, at + 1).join(path.sep) : undefined;
}

/** The .eomodeld directory of a resource, or one picked from the workspace. */
export async function modelDirFor(uri?: vscode.Uri): Promise<string | undefined> {
  const dir = modelDirOf(uri?.fsPath ?? vscode.window.activeTextEditor?.document.uri.fsPath);
  return dir ?? pickModel(undefined, true);
}

/**
 * Quick pick of the workspace models, filtered as the user types the name.
 * The model of the active editor, if any, comes first.
 */
async function pickModel(currentDir?: string, skipSingle = false): Promise<string | undefined> {
  const found = await vscode.workspace.findFiles("**/*.eomodeld/index.eomodeld", "**/{node_modules,target,build,.git}/**");
  if (found.length === 0) {
    void vscode.window.showInformationMessage("No .eomodeld model found in the workspace.");
    return undefined;
  }
  if (skipSingle && found.length === 1) {
    return path.dirname(found[0].fsPath);
  }
  const dirs = found
    .map((item) => path.dirname(item.fsPath))
    .sort((a, b) => Number(b === currentDir) - Number(a === currentDir) || path.basename(a).localeCompare(path.basename(b)) || a.localeCompare(b));
  const picked = await vscode.window.showQuickPick(
    dirs.map((dir) => ({
      label: `$(database) ${path.basename(dir, ".eomodeld")}`,
      description: dir === currentDir ? "current model" : vscode.workspace.asRelativePath(path.dirname(dir)),
      dir,
    })),
    { placeHolder: "Type a model name to open", matchOnDescription: true },
  );
  return picked?.dir;
}

function attachEditor(context: vscode.ExtensionContext, dir: string, panel: vscode.WebviewPanel): void {
  let model: EOModel;
  try {
    model = EOModel.load(dir);
  } catch (error) {
    panel.webview.html = `<p>Could not read ${escapeHtml(dir)}: ${escapeHtml(String((error as Error).message))}</p>`;
    return;
  }
  const media = vscode.Uri.joinPath(context.extensionUri, "media");
  panel.webview.options = { enableScripts: true, localResourceRoots: [media] };
  panel.webview.html = html(panel.webview, media);
  panel.title = `${model.name} (EOModel)`;

  const post = (extra: Record<string, unknown> = {}): void => {
    void panel.webview.postMessage({
      type: "state",
      view: model.view(),
      fields: { entity: ENTITY_FIELDS, attribute: ATTRIBUTE_FIELDS, relationship: RELATIONSHIP_FIELDS },
      ...extra,
    });
  };

  panel.webview.onDidReceiveMessage(async (message: { type: string; op?: string; args?: unknown[] }) => {
    try {
      switch (message.type) {
        case "ready":
          post();
          break;
        case "op": {
          if (!message.op || !OPERATIONS.has(message.op)) {
            throw new Error(`Unknown operation ${message.op}`);
          }
          const method = (model as unknown as Record<string, (...args: unknown[]) => void>)[message.op];
          method.apply(model, message.args ?? []);
          post();
          break;
        }
        case "save": {
          const written = model.save();
          post({ notice: written.length === 0 ? "Nothing to save." : `Saved ${written.length} file${written.length === 1 ? "" : "s"}.` });
          break;
        }
        case "generate":
          if (model.dirty) {
            model.save();
          }
          await generateClasses(dir);
          post();
          break;
        case "revert":
          model = EOModel.load(dir);
          post({ notice: "Reloaded from disk." });
          break;
        case "openFile": {
          const file = message.args?.[0];
          if (typeof file === "string" && fs.existsSync(path.join(dir, file))) {
            await vscode.window.showTextDocument(vscode.Uri.file(path.join(dir, file)), { viewColumn: vscode.ViewColumn.Beside });
          }
          break;
        }
      }
    } catch (error) {
      void panel.webview.postMessage({ type: "error", message: String((error as Error).message) });
      post();
    }
  });

  panel.onDidChangeViewState(() => {
    // Pick up edits made in text editors while the model has no unsaved changes here.
    if (panel.visible && !model.dirty) {
      try {
        model = EOModel.load(dir);
        post();
      } catch {
        // Keep the last good state while a file is being edited.
      }
    }
  });

  panel.onDidDispose(async () => {
    if (!model.dirty) {
      return;
    }
    const save = "Save";
    const choice = await vscode.window.showWarningMessage(`Save changes to ${model.name}.eomodeld?`, save, "Discard");
    if (choice === save) {
      model.save();
    }
  });
}

/** Runs EOGenerator for a model with the .eogen settings or the wolips.eogenerator settings. */
export async function generateClasses(dir: string): Promise<void> {
  const settings = vscode.workspace.getConfiguration("wolips.eogenerator", vscode.Uri.file(dir));
  try {
    const model = EOModel.load(dir);
    const options = optionsForModel(dir, {
      superclass: settings.get<string>("superclass") || "er.extensions.eof.ERXGenericRecord",
      style: settings.get<string>("style") === "plain" ? "plain" : "wonder",
    });
    // Prototypes and destination entities may live in other models of the workspace.
    const found = await vscode.workspace.findFiles("**/*.eomodeld/index.eomodeld", "**/{node_modules,target,build,.git}/**");
    const otherDirs = new Set([...options.refModels, ...found.map((item) => path.dirname(item.fsPath))]);
    otherDirs.delete(dir);
    const others: EOModel[] = [];
    for (const other of otherDirs) {
      try {
        others.push(EOModel.load(other));
      } catch {
        // Skip models that do not load.
      }
    }
    const files = generateModel(model, options, others);
    const written = writeGenerated(files);
    const created = written.filter((item) => !path.basename(item.file).startsWith("_")).length;
    void vscode.window.showInformationMessage(
      `${model.name}: ${files.filter((item) => path.basename(item.file).startsWith("_")).length} entity classes generated, ${written.length - created} updated, ${created} subclasses created in ${vscode.workspace.asRelativePath(options.destination)}.`,
    );
  } catch (error) {
    void vscode.window.showErrorMessage(`EOGenerator: ${String((error as Error).message)}`);
  }
}

function html(webview: vscode.Webview, media: vscode.Uri): string {
  const nonce = Array.from({ length: 24 }, () => Math.floor(Math.random() * 36).toString(36)).join("");
  const script = webview.asWebviewUri(vscode.Uri.joinPath(media, "eomodel.js"));
  const style = webview.asWebviewUri(vscode.Uri.joinPath(media, "eomodel.css"));
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${style}">
<title>EOModel</title>
</head>
<body>
<div id="app"></div>
<script nonce="${nonce}" src="${script}"></script>
</body>
</html>`;
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]!);
}
