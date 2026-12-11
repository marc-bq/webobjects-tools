import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";
import { componentForFile, componentsForJava } from "../navigation/componentIndex";
import { ensureIndex, readOpenOrDisk, toRange } from "../navigation/register";
import { declarationNameAt, fallbackJavaRename, planComponentRename, renameDeclaration, TextEdit } from "./rename";

export function registerRefactoring(context: vscode.ExtensionContext): void {
  const selector: vscode.DocumentSelector = [
    { language: "wod" },
    { language: "html" },
    { pattern: "**/*.wod" },
    { pattern: "**/*.html" },
    { pattern: "**/*.htm" },
  ];
  context.subscriptions.push(
    vscode.languages.registerRenameProvider(selector, {
      prepareRename(document, position) {
        const at = declarationNameAt(document.uri.fsPath, document.getText(), document.offsetAt(position));
        if (!at) {
          throw new Error("Only WebObjects declaration names can be renamed here.");
        }
        return { range: toRange(document.getText(), at.range), placeholder: at.name };
      },
      async provideRenameEdits(document, position, newName) {
        const index = await ensureIndex();
        const text = document.getText();
        const edits = renameDeclaration(index, document.uri.fsPath, text, document.offsetAt(position), newName.trim(), (file) =>
          file === document.uri.fsPath ? text : readOpenOrDisk(file),
        );
        return toWorkspaceEdit(edits);
      },
    }),
    vscode.commands.registerCommand("wolips.renameComponent", async (uri?: vscode.Uri) => {
      await renameComponent(uri);
    }),
  );
}

function toWorkspaceEdit(edits: TextEdit[], workspaceEdit = new vscode.WorkspaceEdit()): vscode.WorkspaceEdit {
  for (const edit of edits) {
    const text = readOpenOrDisk(edit.file) ?? "";
    workspaceEdit.replace(vscode.Uri.file(edit.file), toRange(text, edit.range), edit.text);
  }
  return workspaceEdit;
}

async function renameComponent(uri?: vscode.Uri): Promise<void> {
  const index = await ensureIndex();
  const resource = uri?.fsPath ?? vscode.window.activeTextEditor?.document.uri.fsPath;
  if (!resource) {
    return;
  }
  let component = componentForFile(index, resource);
  if (!component && resource.endsWith(".wo")) {
    component = index.components.find((item) => path.resolve(item.dir) === path.resolve(resource));
  }
  if (!component && resource.endsWith(".java")) {
    component = componentsForJava(index, resource)[0];
  }
  if (!component) {
    void vscode.window.showInformationMessage("Open a component file, its Java class, or select its .wo folder to rename it.");
    return;
  }
  const oldName = component.name;
  const newName = (
    await vscode.window.showInputBox({
      title: `Rename component ${oldName}`,
      value: oldName,
      validateInput: (value) => (/^[A-Za-z_][A-Za-z0-9_]*$/.test(value.trim()) ? undefined : "Not a valid component name"),
    })
  )?.trim();
  if (!newName || newName === oldName) {
    return;
  }

  await vscode.workspace.saveAll(false);
  let plan;
  try {
    plan = planComponentRename(index, component, newName, readOpenOrDisk);
  } catch (error) {
    void vscode.window.showErrorMessage(String((error as Error).message));
    return;
  }

  // The Java class first: the Java language support renames the file and every reference.
  let javaDone = false;
  if (plan.javaFile && plan.javaClassRange) {
    const javaText = readOpenOrDisk(plan.javaFile) ?? "";
    try {
      const javaEdit = await vscode.commands.executeCommand<vscode.WorkspaceEdit | undefined>(
        "vscode.executeDocumentRenameProvider",
        vscode.Uri.file(plan.javaFile),
        toRange(javaText, plan.javaClassRange).start,
        newName,
      );
      if (javaEdit && javaEdit.size > 0) {
        javaDone = await vscode.workspace.applyEdit(javaEdit);
      }
    } catch {
      javaDone = false;
    }
    if (!javaDone) {
      const fallback = fallbackJavaRename(plan.javaFile, javaText, oldName, newName);
      plan.edits.push(...fallback.edits);
      if (fallback.rename) {
        plan.renames.push(fallback.rename);
      }
    }
  }

  const edit = toWorkspaceEdit(plan.edits);
  for (const rename of plan.renames) {
    edit.renameFile(vscode.Uri.file(rename.from), vscode.Uri.file(rename.to), { overwrite: false });
  }
  const applied = await vscode.workspace.applyEdit(edit);
  if (!applied) {
    void vscode.window.showErrorMessage(`Could not rename ${oldName}.`);
    return;
  }
  await vscode.workspace.saveAll(false);
  const note = plan.javaFile && !javaDone ? " Java references outside the class file were not changed; install Language Support for Java to rename them too." : "";
  void vscode.window.showInformationMessage(`Renamed ${oldName} to ${newName}.${note}`);
  const target = plan.renames.find((item) => item.to.endsWith(".wo"))?.to;
  const html = target && path.join(target, `${newName}.html`);
  if (html && fs.existsSync(html)) {
    await vscode.commands.executeCommand("wolips.openComponent", vscode.Uri.file(html));
  }
}
