import * as path from "path";
import * as vscode from "vscode";
import {
  DEFAULT_ROOTS,
  findWoaBundles,
  javaAttachConfig,
  javaLaunchConfig,
  readWoa,
  splitArgs,
  WebObjectsLaunchConfig,
  WoRoots,
} from "./woa";

const JAVA_DEBUGGER = "vscjava.vscode-java-debug";

export function registerLaunch(context: vscode.ExtensionContext): void {
  const provider: vscode.DebugConfigurationProvider = {
    provideDebugConfigurations() {
      return initialConfigurations();
    },
    resolveDebugConfiguration(folder, config) {
      return resolve(folder, config as vscode.DebugConfiguration & WebObjectsLaunchConfig);
    },
  };
  context.subscriptions.push(
    vscode.debug.registerDebugConfigurationProvider("webobjects", provider),
    vscode.debug.registerDebugConfigurationProvider("webobjects", { provideDebugConfigurations: () => dynamicConfigurations() }, vscode.DebugConfigurationProviderTriggerKind.Dynamic),
  );
}

export function initialConfigurations(): vscode.DebugConfiguration[] {
  return [
    {
      type: "webobjects",
      request: "launch",
      name: "WebObjects: Launch",
      port: 55555,
      autoOpenInBrowser: true,
    },
    {
      type: "webobjects",
      request: "attach",
      name: "WebObjects: Attach",
      hostName: "localhost",
      port: 8000,
    },
  ];
}

function dynamicConfigurations(): vscode.DebugConfiguration[] {
  const roots = (vscode.workspace.workspaceFolders ?? []).map((folder) => folder.uri.fsPath);
  return findWoaBundles(roots).map((woa) => ({
    type: "webobjects",
    request: "launch",
    name: `WebObjects: ${path.basename(woa, ".woa")}`,
    woa,
  }));
}

async function resolve(
  folder: vscode.WorkspaceFolder | undefined,
  config: vscode.DebugConfiguration & WebObjectsLaunchConfig,
): Promise<vscode.DebugConfiguration | undefined> {
  // F5 with no launch.json gives an empty configuration.
  if (!config.type && !config.request && !config.name) {
    Object.assign(config, initialConfigurations()[0]);
  }
  if (!vscode.extensions.getExtension(JAVA_DEBUGGER)) {
    const install = "Install Debugger for Java";
    const choice = await vscode.window.showErrorMessage(
      "WebObjects launch and attach run through Debugger for Java, which is not installed.",
      install,
    );
    if (choice === install) {
      await vscode.commands.executeCommand("workbench.extensions.search", JAVA_DEBUGGER);
    }
    return undefined;
  }
  if (config.request === "attach") {
    return javaAttachConfig(config) as vscode.DebugConfiguration;
  }

  const settings = vscode.workspace.getConfiguration("wolips.launch", folder);
  const woa = await chooseWoa(folder, config.woa);
  if (!woa) {
    return undefined;
  }
  const roots: WoRoots = {
    woRoot: settings.get<string>("woRoot") || DEFAULT_ROOTS.woRoot,
    localRoot: settings.get<string>("localRoot") || DEFAULT_ROOTS.localRoot,
    homeRoot: DEFAULT_ROOTS.homeRoot,
  };
  const bundle = readWoa(woa, roots);
  if (bundle.classPaths.length === 0) {
    void vscode.window.showErrorMessage(`${path.basename(woa)} has no class path file. Build the application again.`);
    return undefined;
  }
  try {
    return javaLaunchConfig(config, bundle, splitArgs(settings.get<string[]>("vmArgs") ?? [])) as vscode.DebugConfiguration;
  } catch (error) {
    void vscode.window.showErrorMessage(String((error as Error).message));
    return undefined;
  }
}

async function chooseWoa(folder: vscode.WorkspaceFolder | undefined, configured: string | undefined): Promise<string | undefined> {
  const base = folder?.uri.fsPath ?? vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? "";
  if (configured) {
    const resolved = path.isAbsolute(configured) ? configured : path.join(base, configured);
    return resolved;
  }
  const roots = folder ? [folder.uri.fsPath] : (vscode.workspace.workspaceFolders ?? []).map((item) => item.uri.fsPath);
  const bundles = findWoaBundles(roots);
  if (bundles.length === 0) {
    void vscode.window.showErrorMessage(
      "No .woa bundle found in target/, build/, or dist/. Build the application first, for example with mvn package.",
    );
    return undefined;
  }
  if (bundles.length === 1) {
    return bundles[0];
  }
  const picked = await vscode.window.showQuickPick(
    bundles.map((dir) => ({ label: path.basename(dir), description: path.relative(base, dir), dir })),
    { placeHolder: "WebObjects application to launch" },
  );
  return picked?.dir;
}
