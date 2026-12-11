import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";
import { ensureIndex } from "../navigation/register";
import {
  commonSuperclass,
  componentsDirFor,
  conflicts,
  KNOWN_SUPERCLASSES,
  planComponent,
  projectRoot,
  suggestJavaLocation,
  superclassImport,
  validComponentName,
  writePlan,
} from "./newComponent";

export function registerWizards(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.commands.registerCommand("wolips.newComponent", async (uri?: vscode.Uri) => {
      await newComponent(uri);
    }),
  );
}

async function newComponent(uri?: vscode.Uri): Promise<void> {
  const index = await ensureIndex();
  const resource = uri?.fsPath ?? vscode.window.activeTextEditor?.document.uri.fsPath;
  let componentsDir = resource ? componentsDirFor(index, resource) : undefined;
  if (!componentsDir) {
    const picked = await vscode.window.showOpenDialog({
      canSelectFolders: true,
      canSelectFiles: false,
      openLabel: "Create component here",
      defaultUri: vscode.workspace.workspaceFolders?.[0]?.uri,
    });
    componentsDir = picked?.[0]?.fsPath;
  }
  if (!componentsDir) {
    return;
  }

  const name = await vscode.window.showInputBox({
    title: "New WebObjects component",
    prompt: `Component name (in ${vscode.workspace.asRelativePath(componentsDir)})`,
    validateInput: (value) => validComponentName(value.trim()),
  });
  if (!name) {
    return;
  }

  const template = await vscode.window.showQuickPick(
    [
      { label: "HTML and WOD", description: "Name.html with <webobject> tags and Name.wod", value: "wod" as const },
      { label: "Inline HTML", description: "Name.html with Wonder <wo:...> tags only", value: "inline" as const },
    ],
    { title: "Template" },
  );
  if (!template) {
    return;
  }

  const common = commonSuperclass(index);
  const superclassChoices = [common, ...Object.keys(KNOWN_SUPERCLASSES).filter((item) => item !== common)];
  const superPick = await vscode.window.showQuickPick(
    [...superclassChoices.map((label) => ({ label })), { label: "Other…" }],
    { title: "Superclass" },
  );
  if (!superPick) {
    return;
  }
  let superclass = superPick.label;
  if (superclass === "Other…") {
    const typed = await vscode.window.showInputBox({ title: "Superclass", prompt: "Simple or fully qualified class name" });
    if (!typed) {
      return;
    }
    superclass = typed.trim();
  }

  const suggested = suggestJavaLocation(index, componentsDir);
  const packageName = await vscode.window.showInputBox({
    title: "Java package",
    value: suggested?.packageName ?? "",
    prompt: "Package of the component class (empty for the default package)",
    validateInput: (value) => (value === "" || /^[a-z_][\w]*(\.[a-z_][\w]*)*$/i.test(value) ? undefined : "Not a Java package name"),
  });
  if (packageName === undefined) {
    return;
  }
  let javaDir = suggested?.javaDir;
  if (!javaDir) {
    const picked = await vscode.window.showOpenDialog({
      canSelectFolders: true,
      canSelectFiles: false,
      openLabel: "Java source folder",
      defaultUri: vscode.Uri.file(projectRoot(componentsDir) ?? componentsDir),
    });
    javaDir = picked?.[0]?.fsPath;
    if (!javaDir) {
      return;
    }
  }
  // A suggestion next to a sibling class already sits in its package folder.
  if (!suggested || suggested.packageName !== packageName) {
    const root = suggested && suggested.packageName ? stripPackage(suggested.javaDir, suggested.packageName) : javaDir;
    javaDir = packageName ? path.join(root, ...packageName.split(".")) : root;
  }

  const api = await vscode.window.showQuickPick(
    [
      { label: "No .api file", value: false },
      { label: "Create Name.api", description: "for a reusable component with documented bindings", value: true },
    ],
    { title: "Bindings API" },
  );
  if (!api) {
    return;
  }

  const plan = planComponent({
    name: name.trim(),
    componentsDir,
    javaDir,
    packageName,
    superclass: superclass.includes(".") ? superclass.slice(superclass.lastIndexOf(".") + 1) : superclass,
    superclassImport: superclassImport(index, superclass, componentsDir),
    template: template.value,
    api: api.value,
  });
  const existing = conflicts(plan);
  if (existing.length > 0) {
    void vscode.window.showErrorMessage(`Not created: ${existing.map((file) => vscode.workspace.asRelativePath(file)).join(", ")} already exists.`);
    return;
  }
  writePlan(plan);
  const html = plan[0].file;
  if (fs.existsSync(html)) {
    await vscode.commands.executeCommand("wolips.openComponent", vscode.Uri.file(html));
  }
}

function stripPackage(dir: string, packageName: string): string {
  const parts = packageName.split(".");
  let current = dir;
  for (let i = parts.length - 1; i >= 0 && path.basename(current) === parts[i]; i -= 1) {
    current = path.dirname(current);
  }
  return current;
}
