import * as path from "path";
import * as vscode from "vscode";
import { ensureIndex, readOpenOrDisk, toRange } from "./register";
import { resolveDefinition, TargetLocation } from "./resolve";

const DELAY_MS = 120;

const highlight = vscode.window.createTextEditorDecorationType({
  backgroundColor: new vscode.ThemeColor("editor.findMatchHighlightBackground"),
  borderColor: new vscode.ThemeColor("editor.findMatchBorder"),
  borderStyle: "solid",
  borderWidth: "1px",
  isWholeLine: false,
});

let timer: NodeJS.Timeout | undefined;
let generation = 0;
const highlighted = new Set<vscode.TextEditor>();

/**
 * Keeps the companion editors in step with the cursor: a WebObject name in HTML scrolls the
 * visible WOD to its declaration, and a key path in HTML or WOD scrolls the visible Java to its member.
 * Only editors already on screen move; focus and their cursors stay where they are.
 */
export function registerSyncScroll(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    highlight,
    { dispose: () => timer && clearTimeout(timer) },
    vscode.window.onDidChangeTextEditorSelection((event) => {
      if (event.kind === vscode.TextEditorSelectionChangeKind.Command) {
        return;
      }
      schedule(event.textEditor);
    }),
    vscode.window.onDidChangeVisibleTextEditors(() => clearHighlights()),
  );
}

function enabled(): boolean {
  return vscode.workspace.getConfiguration("wolips").get<boolean>("syncScroll", true);
}

function schedule(editor: vscode.TextEditor): void {
  if (timer) {
    clearTimeout(timer);
  }
  const lower = editor.document.uri.fsPath.toLowerCase();
  if (!enabled() || editor.document.uri.scheme !== "file" || !/\.(wod|html?)$/.test(lower)) {
    clearHighlights();
    return;
  }
  const run = ++generation;
  timer = setTimeout(() => {
    void sync(editor, run);
  }, DELAY_MS);
}

async function sync(editor: vscode.TextEditor, run: number): Promise<void> {
  let hits: TargetLocation[] = [];
  try {
    const index = await ensureIndex();
    const document = editor.document;
    const text = document.getText();
    const offset = document.offsetAt(editor.selection.active);
    hits = resolveDefinition(
      index,
      document.uri.fsPath,
      text,
      offset,
      (file) => (sameFile(file, document.uri.fsPath) ? text : readOpenOrDisk(file)),
      { includeTypes: false },
    );
  } catch {
    hits = [];
  }
  if (run !== generation) {
    return;
  }
  clearHighlights();
  const source = editor.document.uri.fsPath;
  for (const hit of hits) {
    if (sameFile(hit.file, source)) {
      continue;
    }
    const target = vscode.window.visibleTextEditors.find(
      (item) => item !== editor && sameFile(item.document.uri.fsPath, hit.file),
    );
    if (!target) {
      continue;
    }
    const range = toRange(target.document.getText(), hit.range);
    target.revealRange(range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
    target.setDecorations(highlight, [range]);
    highlighted.add(target);
    // Reveal only the first visible target so the other panes don't jump around.
    break;
  }
}

function clearHighlights(): void {
  for (const editor of highlighted) {
    editor.setDecorations(highlight, []);
  }
  highlighted.clear();
}

function sameFile(a: string, b: string): boolean {
  return path.resolve(a) === path.resolve(b);
}
