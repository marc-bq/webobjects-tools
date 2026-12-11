import * as path from "path";
import * as vscode from "vscode";
import { elementDefinitionFor } from "../navigation/elementLookup";
import { ensureIndex } from "../navigation/register";
import { ApiModel, DEFAULTS_LISTS, parseApiModel, setValidationExpression, writeApiModel } from "./apiDocument";

export const API_VIEW_TYPE = "wolips.apiEditor";

type ApiOperation =
  | { op: "setClass"; value: string }
  | { op: "setComponentContent"; value: boolean }
  | { op: "addBinding"; name: string }
  | { op: "renameBinding"; index: number; value: string }
  | { op: "setRequired"; index: number; value: boolean }
  | { op: "setDefaults"; index: number; value: string }
  | { op: "removeBinding"; index: number }
  | { op: "moveBinding"; index: number; delta: number }
  | { op: "addValidation"; message: string; expression: string }
  | { op: "setMessage"; index: number; value: string }
  | { op: "setExpression"; index: number; value: string }
  | { op: "removeValidation"; index: number }
  | { op: "addJavaBindings" };

/** Applies one editor operation to the model. Throws with a message for the user when it is not valid. */
export function applyApiOperation(model: ApiModel, operation: ApiOperation, javaKeys: string[] = []): void {
  const binding = (index: number) => {
    const found = model.bindings[index];
    if (!found) {
      throw new Error("That binding no longer exists.");
    }
    return found;
  };
  const validation = (index: number) => {
    const found = model.validations[index];
    if (!found) {
      throw new Error("That validation no longer exists.");
    }
    return found;
  };
  const checkName = (name: string, except?: number): void => {
    if (!/^[A-Za-z_][\w]*$/.test(name)) {
      throw new Error(`'${name}' is not a valid binding name.`);
    }
    if (model.bindings.some((item, index) => item.name === name && index !== except)) {
      throw new Error(`Binding '${name}' already exists.`);
    }
  };
  switch (operation.op) {
    case "setClass":
      model.className = operation.value.trim();
      break;
    case "setComponentContent":
      model.componentContent = operation.value;
      break;
    case "addBinding":
      checkName(operation.name);
      model.bindings.push({ name: operation.name, required: false, defaults: "", extra: [] });
      break;
    case "renameBinding":
      checkName(operation.value, operation.index);
      binding(operation.index).name = operation.value;
      break;
    case "setRequired":
      binding(operation.index).required = operation.value;
      break;
    case "setDefaults":
      binding(operation.index).defaults = operation.value;
      break;
    case "removeBinding":
      binding(operation.index);
      model.bindings.splice(operation.index, 1);
      break;
    case "moveBinding": {
      const item = binding(operation.index);
      const to = operation.index + operation.delta;
      if (to >= 0 && to < model.bindings.length) {
        model.bindings.splice(operation.index, 1);
        model.bindings.splice(to, 0, item);
      }
      break;
    }
    case "addValidation": {
      const added = { message: operation.message, expression: "", conditions: [] };
      setValidationExpression(added, operation.expression);
      model.validations.push(added);
      break;
    }
    case "setMessage":
      validation(operation.index).message = operation.value;
      break;
    case "setExpression":
      setValidationExpression(validation(operation.index), operation.value);
      break;
    case "removeValidation":
      validation(operation.index);
      model.validations.splice(operation.index, 1);
      break;
    case "addJavaBindings":
      for (const key of javaKeys) {
        if (!model.bindings.some((item) => item.name === key)) {
          model.bindings.push({ name: key, required: false, defaults: "", extra: [] });
        }
      }
      break;
  }
}

export function registerApiEditor(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider(
      API_VIEW_TYPE,
      {
        resolveCustomTextEditor(document, panel) {
          attach(context, document, panel);
        },
      },
      { webviewOptions: { retainContextWhenHidden: true } },
    ),
    vscode.commands.registerCommand("wolips.editComponentApi", async (uri?: vscode.Uri) => {
      const target = uri ?? vscode.window.activeTextEditor?.document.uri;
      if (target) {
        await vscode.commands.executeCommand("vscode.openWith", target, API_VIEW_TYPE);
      }
    }),
  );
}

function attach(context: vscode.ExtensionContext, document: vscode.TextDocument, panel: vscode.WebviewPanel): void {
  const media = vscode.Uri.joinPath(context.extensionUri, "media");
  panel.webview.options = { enableScripts: true, localResourceRoots: [media] };
  const nonce = Array.from({ length: 24 }, () => Math.floor(Math.random() * 36).toString(36)).join("");
  const script = panel.webview.asWebviewUri(vscode.Uri.joinPath(media, "api.js"));
  const style = panel.webview.asWebviewUri(vscode.Uri.joinPath(media, "eomodel.css"));
  panel.webview.html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${panel.webview.cspSource}; script-src 'nonce-${nonce}';">
<link rel="stylesheet" href="${style}">
<title>API</title>
</head>
<body><div id="app"></div><script nonce="${nonce}" src="${script}"></script></body>
</html>`;

  const post = (error?: string): void => {
    void panel.webview.postMessage({
      type: "state",
      name: path.basename(document.uri.fsPath),
      model: parseApiModel(document.getText()),
      defaults: DEFAULTS_LISTS,
      error,
    });
  };

  const changes = vscode.workspace.onDidChangeTextDocument((event) => {
    if (event.document.uri.toString() === document.uri.toString()) {
      post();
    }
  });
  panel.onDidDispose(() => changes.dispose());

  panel.webview.onDidReceiveMessage(async (message: { type: string; operation?: ApiOperation }) => {
    if (message.type === "ready") {
      post();
      return;
    }
    if (message.type === "openText") {
      await vscode.commands.executeCommand("vscode.openWith", document.uri, "default");
      return;
    }
    if (message.type !== "op" || !message.operation) {
      return;
    }
    try {
      const model = parseApiModel(document.getText());
      let javaKeys: string[] = [];
      if (message.operation.op === "addJavaBindings") {
        const index = await ensureIndex();
        const name = model.className.replace(/\.java$/, "").split(".").pop() || path.basename(document.uri.fsPath, ".api");
        const definition = elementDefinitionFor(index, name, document.uri.fsPath);
        javaKeys = definition && definition.source.endsWith(".java") ? definition.bindings.map((item) => item.name) : [];
        if (javaKeys.length === 0) {
          throw new Error(`No Java class with fields or setters found for ${name}.`);
        }
      }
      applyApiOperation(model, message.operation, javaKeys);
      const text = writeApiModel(model);
      if (text !== document.getText()) {
        const edit = new vscode.WorkspaceEdit();
        edit.replace(document.uri, new vscode.Range(document.positionAt(0), document.positionAt(document.getText().length)), text);
        await vscode.workspace.applyEdit(edit);
      }
    } catch (error) {
      post(String((error as Error).message));
    }
  });
}
