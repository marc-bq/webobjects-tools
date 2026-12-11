import * as path from "path";
import * as vscode from "vscode";
import { buildIndex, componentsForJava, javaForComponent, WorkspaceIndex } from "./componentIndex";
import { positionAt, OffsetRange } from "./text";
import { resolveDefinition, TargetLocation } from "./resolve";
import { findBindingUsages, usageCounts } from "./usages";
import { registerSyncScroll } from "./syncScroll";
import { completeKeyPath } from "./completion";

let index: WorkspaceIndex | undefined;
let building: Promise<WorkspaceIndex> | undefined;
const lensEmitter = new vscode.EventEmitter<void>();

export function registerNavigation(context: vscode.ExtensionContext): void {
  const refresh = (): void => {
    index = undefined;
    building = undefined;
    lensEmitter.fire();
  };
  void ensureIndex();

  const watcher = vscode.workspace.createFileSystemWatcher("**/*.{java,wod,html,htm}");
  context.subscriptions.push(watcher, lensEmitter);
  watcher.onDidCreate(refresh);
  watcher.onDidChange(refresh);
  watcher.onDidDelete(refresh);
  context.subscriptions.push(vscode.workspace.onDidSaveTextDocument(refresh));
  registerSyncScroll(context);

  const provider: vscode.DefinitionProvider = {
    provideDefinition(document, position) {
      return provideDefinition(document, position);
    },
  };
  const selector: vscode.DocumentSelector = [
    { language: "wod" },
    { language: "html" },
    { pattern: "**/*.wod" },
    { pattern: "**/*.html" },
    { pattern: "**/*.htm" },
  ];
  context.subscriptions.push(vscode.languages.registerDefinitionProvider(selector, provider));
  context.subscriptions.push(
    vscode.languages.registerCompletionItemProvider(
      selector,
      {
        provideCompletionItems(document, position) {
          return provideKeyPathCompletions(document, position);
        },
      },
      ".",
      "$",
    ),
  );

  context.subscriptions.push(
    vscode.languages.registerCodeLensProvider({ language: "java", pattern: "**/*.java" }, {
      onDidChangeCodeLenses: lensEmitter.event,
      async provideCodeLenses(document) {
        try {
          const current = await ensureIndex();
          const counts = usageCounts(current, document.uri.fsPath, document.getText(), (file) => readOpenOrDisk(file));
          return counts.map((item) => {
            const range = toRange(document.getText(), item.member.range);
            const title = item.count === 1 ? "1 HTML/WOD usage" : `${item.count} HTML/WOD usages`;
            return new vscode.CodeLens(range, {
              title,
              command: "wolips.showBindingUsages",
              arguments: [document.uri, range.start],
            });
          });
        } catch {
          return [];
        }
      },
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("wolips.showBindingUsages", async (uri?: vscode.Uri, position?: vscode.Position) => {
      await showBindingUsages(uri, position);
    }),
  );
  context.subscriptions.push(
    vscode.commands.registerCommand("wolips.goToTemplate", async () => {
      await goToTemplate();
    }),
  );
  context.subscriptions.push(
    vscode.commands.registerCommand("wolips.goToJava", async () => {
      await goToJava();
    }),
  );
}

export async function ensureIndex(): Promise<WorkspaceIndex> {
  if (index) {
    return index;
  }
  if (!building) {
    building = Promise.resolve().then(() => {
      const roots = (vscode.workspace.workspaceFolders ?? []).map((folder) => folder.uri.fsPath);
      index = buildIndex(roots);
      return index;
    });
  }
  return building;
}

export function readOpenOrDisk(file: string): string | undefined {
  const open = vscode.workspace.textDocuments.find((doc) => doc.uri.fsPath === file);
  if (open) {
    return open.getText();
  }
  try {
    return require("fs").readFileSync(file, "utf8") as string;
  } catch {
    return undefined;
  }
}

async function provideDefinition(
  document: vscode.TextDocument,
  position: vscode.Position,
): Promise<vscode.Location[] | undefined> {
  try {
    const current = await ensureIndex();
    const text = document.getText();
    const offset = document.offsetAt(position);
    const hits = resolveDefinition(current, document.uri.fsPath, text, offset, (file) => {
      if (path.resolve(file) === path.resolve(document.uri.fsPath)) {
        return text;
      }
      return readOpenOrDisk(file);
    });
    if (hits.length === 0) {
      return undefined;
    }
    return hits.map((hit) => locationOf(hit, hit.file === document.uri.fsPath ? text : readOpenOrDisk(hit.file) ?? ""));
  } catch {
    return undefined;
  }
}

async function provideKeyPathCompletions(
  document: vscode.TextDocument,
  position: vscode.Position,
): Promise<vscode.CompletionItem[] | undefined> {
  try {
    const current = await ensureIndex();
    const result = completeKeyPath(current, document.uri.fsPath, document.getText(), document.offsetAt(position));
    if (!result) {
      return undefined;
    }
    const range = new vscode.Range(document.positionAt(result.range.start), position);
    return result.items.map((item) => {
      const completion = new vscode.CompletionItem(
        item.key,
        item.kind === "method" ? vscode.CompletionItemKind.Method : vscode.CompletionItemKind.Field,
      );
      completion.detail = `${item.typeName} — ${item.owner}`;
      completion.range = range;
      // Members of the component class first, then each superclass in turn.
      completion.sortText = `${item.depth.toString().padStart(2, "0")}${item.key}`;
      return completion;
    });
  } catch {
    return undefined;
  }
}

function locationOf(hit: TargetLocation, text: string): vscode.Location {
  return new vscode.Location(vscode.Uri.file(hit.file), toRange(text, hit.range));
}

export function toRange(text: string, range: OffsetRange): vscode.Range {
  const start = positionAt(text, range.start);
  const end = positionAt(text, range.end);
  return new vscode.Range(start.line, start.character, end.line, end.character);
}

async function showBindingUsages(uri?: vscode.Uri, position?: vscode.Position): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  const targetUri = uri ?? editor?.document.uri;
  if (!targetUri) {
    return;
  }
  const document = await vscode.workspace.openTextDocument(targetUri);
  if (!document.fileName.endsWith(".java")) {
    void vscode.window.showInformationMessage("Open a Java member to see HTML and WOD usages.");
    return;
  }
  const offset = position ? document.offsetAt(position) : editor && editor.document.uri.toString() === document.uri.toString() ? document.offsetAt(editor.selection.active) : 0;
  const current = await ensureIndex();
  const hits = findBindingUsages(current, document.uri.fsPath, document.getText(), offset, (file) => readOpenOrDisk(file));
  if (hits.length === 0) {
    void vscode.window.showInformationMessage("No HTML or WOD usages found for this member.");
    return;
  }
  if (hits.length === 1) {
    await openHit(hits[0]);
    return;
  }
  const picked = await vscode.window.showQuickPick(
    hits.map((hit) => {
      const text = readOpenOrDisk(hit.file) ?? "";
      const pos = positionAt(text, hit.range.start);
      return {
        label: `${path.basename(hit.file)}:${pos.line + 1}`,
        description: hit.file,
        hit,
      };
    }),
    { placeHolder: "HTML and WOD usages" },
  );
  if (picked) {
    await openHit(picked.hit);
  }
}

async function openHit(hit: TargetLocation): Promise<void> {
  const document = await vscode.workspace.openTextDocument(vscode.Uri.file(hit.file));
  const range = toRange(document.getText(), hit.range);
  await vscode.window.showTextDocument(document, { selection: range });
}

async function goToTemplate(): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    return;
  }
  const current = await ensureIndex();
  const components = componentsForJava(current, editor.document.uri.fsPath);
  const component = components[0];
  const html = component?.html[0];
  if (!html) {
    void vscode.window.showInformationMessage("No component template found for this Java class.");
    return;
  }
  const document = await vscode.workspace.openTextDocument(vscode.Uri.file(html));
  await vscode.window.showTextDocument(document);
}

async function goToJava(): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    return;
  }
  const current = await ensureIndex();
  const { componentForFile } = await import("./componentIndex");
  const component = componentForFile(current, editor.document.uri.fsPath);
  if (!component) {
    void vscode.window.showInformationMessage("No component found for this file.");
    return;
  }
  const java = javaForComponent(current, component);
  if (!java) {
    void vscode.window.showInformationMessage("No Java class found for this component.");
    return;
  }
  const document = await vscode.workspace.openTextDocument(vscode.Uri.file(java.file));
  await vscode.window.showTextDocument(document, { selection: toRange(document.getText(), java.model.nameRange) });
}
