import * as vscode from "vscode";
import { analyzeFile } from "./diagnostics";
import { ensureIndex, readOpenOrDisk, toRange } from "./register";

const DELAY_MS = 300;

let collection: vscode.DiagnosticCollection | undefined;
const timers = new Map<string, NodeJS.Timeout>();

export function registerDiagnostics(context: vscode.ExtensionContext): void {
  collection = vscode.languages.createDiagnosticCollection("wolips");
  context.subscriptions.push(
    collection,
    { dispose: () => timers.forEach((timer) => clearTimeout(timer)) },
    vscode.workspace.onDidOpenTextDocument((document) => schedule(document)),
    vscode.workspace.onDidChangeTextDocument((event) => schedule(event.document)),
    vscode.workspace.onDidCloseTextDocument((document) => collection?.delete(document.uri)),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration("wolips.diagnostics")) {
        refreshDiagnostics();
      }
    }),
  );
  refreshDiagnostics();
}

/** Analyzes every open component file again, for example after the workspace index changed. */
export function refreshDiagnostics(): void {
  for (const document of vscode.workspace.textDocuments) {
    schedule(document);
  }
}

function enabled(): boolean {
  return vscode.workspace.getConfiguration("wolips").get<boolean>("diagnostics", true);
}

function isComponentFile(document: vscode.TextDocument): boolean {
  return document.uri.scheme === "file" && /\.(wod|html?)$/i.test(document.uri.fsPath);
}

function schedule(document: vscode.TextDocument): void {
  if (!isComponentFile(document)) {
    return;
  }
  const key = document.uri.toString();
  const pending = timers.get(key);
  if (pending) {
    clearTimeout(pending);
  }
  timers.set(
    key,
    setTimeout(() => {
      timers.delete(key);
      void analyze(document);
    }, DELAY_MS),
  );
}

async function analyze(document: vscode.TextDocument): Promise<void> {
  if (!collection || document.isClosed) {
    return;
  }
  if (!enabled()) {
    collection.delete(document.uri);
    return;
  }
  try {
    const index = await ensureIndex();
    const text = document.getText();
    const problems = analyzeFile(index, document.uri.fsPath, text, (file) =>
      file === document.uri.fsPath ? text : readOpenOrDisk(file),
    );
    collection.set(
      document.uri,
      problems.map((problem) => {
        const diagnostic = new vscode.Diagnostic(
          toRange(text, problem.range),
          problem.message,
          problem.severity === "error" ? vscode.DiagnosticSeverity.Error : vscode.DiagnosticSeverity.Warning,
        );
        diagnostic.source = "WOLips";
        diagnostic.code = problem.code;
        return diagnostic;
      }),
    );
  } catch {
    collection.delete(document.uri);
  }
}
