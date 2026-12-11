import * as path from "path";
import * as vscode from "vscode";
import { registerEOModelEditor } from "./eomodel/editor";
import { registerLaunch } from "./launch/register";
import { registerWizards } from "./wizard/register";
import { registerRefactoring } from "./refactor/register";
import { registerTasks } from "./tasks/register";
import { registerApiEditor } from "./api/editor";
import { registerLayout } from "./layout/register";
import { registerNavigation } from "./navigation/register";
import {
  LanguageClient,
  LanguageClientOptions,
  ServerOptions,
  TransportKind,
} from "vscode-languageclient/node";

let client: LanguageClient | undefined;

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  registerNavigation(context);
  registerLayout(context);
  registerLaunch(context);
  registerEOModelEditor(context);
  registerWizards(context);
  registerRefactoring(context);
  registerTasks(context);
  registerApiEditor(context);
  const serverModule = context.asAbsolutePath(
    path.join("server", "out", "server.js"),
  );

  const serverOptions: ServerOptions = {
    run: { module: serverModule, transport: TransportKind.ipc },
    debug: {
      module: serverModule,
      transport: TransportKind.ipc,
      options: { execArgv: ["--nolazy", "--inspect=6009"] },
    },
  };

  const clientOptions: LanguageClientOptions = {
    documentSelector: [
      { scheme: "file", language: "wod" },
      { scheme: "untitled", language: "wod" },
    ],
    outputChannelName: "WOLips Language Server",
  };

  client = new LanguageClient(
    "wolips",
    "WOLips Language Server",
    serverOptions,
    clientOptions,
  );

  context.subscriptions.push({
    dispose: () => {
      void client?.stop();
    },
  });

  await client.start();
}

export async function deactivate(): Promise<void> {
  if (!client) {
    return;
  }
  const stopping = client;
  client = undefined;
  await stopping.stop();
}
