import * as path from "path";
import * as vscode from "vscode";
import { buildIndex, WorkspaceIndex } from "../navigation/componentIndex";
import { filesForComponent, findComponent } from "./files";
import {
  BUILTIN_PRESETS,
  ComponentRole,
  LayoutPreset,
  PlannedLayout,
  choosePresetId,
  planLayout,
  presetFromOpenGroups,
  resolvePresets,
  roleOfFile,
} from "./presets";

const LAST_PRESET_KEY = "wolips.componentLayout.lastPreset";

let lastApplied: LayoutPreset | undefined;
let lastComponentPath: string | undefined;

interface LayoutSettings {
  activePreset: string;
  rememberLast: boolean;
  presets: Record<string, unknown>;
}

export function registerLayout(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.commands.registerCommand("wolips.openComponent", async (arg?: vscode.Uri | { current?: boolean }) => {
      if (arg instanceof vscode.Uri) {
        await openComponent(context, arg);
        return;
      }
      if (arg?.current) {
        // The keyboard shortcut opens the component of the active editor.
        await openComponent(context);
        return;
      }
      // From the Command Palette: pick any component by name.
      const dir = await pickComponent(activeComponentDir());
      if (dir) {
        await openComponent(context, vscode.Uri.file(dir));
      }
    }),
  );
  context.subscriptions.push(
    vscode.commands.registerCommand("wolips.openComponentWithLayout", async (uri?: vscode.Uri) => {
      const presetId = await pickPreset(context, "Open component with layout");
      if (!presetId) {
        return;
      }
      await rememberPreset(context, presetId);
      await openComponent(context, uri, presetId);
    }),
  );
  context.subscriptions.push(
    vscode.commands.registerCommand("wolips.chooseComponentLayout", async () => {
      const presetId = await pickPreset(context, "Component layout");
      if (!presetId) {
        return;
      }
      await rememberPreset(context, presetId);
      if (lastComponentPath || vscode.window.activeTextEditor) {
        await openComponent(context, undefined, presetId);
      }
    }),
  );
  context.subscriptions.push(
    vscode.commands.registerCommand("wolips.saveComponentLayout", async () => {
      await saveCurrentLayout(context);
    }),
  );
  context.subscriptions.push(
    vscode.commands.registerCommand("wolips.resetComponentLayout", async () => {
      await rememberPreset(context, "default");
      void vscode.window.showInformationMessage("Component layout reset to the default preset.");
    }),
  );
}

function readSettings(): LayoutSettings {
  const config = vscode.workspace.getConfiguration("wolips");
  const value = config.get<Partial<LayoutSettings>>("componentLayout") ?? {};
  return {
    activePreset: typeof value.activePreset === "string" ? value.activePreset : "default",
    rememberLast: value.rememberLast !== false,
    presets: value.presets && typeof value.presets === "object" ? value.presets : {},
  };
}

function currentPresets(): Record<string, LayoutPreset> {
  const settings = readSettings();
  const saved = settings.presets;
  return resolvePresets(saved);
}

async function rememberPreset(context: vscode.ExtensionContext, presetId: string): Promise<void> {
  await context.globalState.update(LAST_PRESET_KEY, presetId);
  const config = vscode.workspace.getConfiguration("wolips");
  const current = config.get<Record<string, unknown>>("componentLayout") ?? {};
  await config.update(
    "componentLayout",
    { ...current, activePreset: presetId },
    vscode.ConfigurationTarget.Global,
  );
}

async function pickPreset(
  context: vscode.ExtensionContext,
  placeHolder: string,
): Promise<string | undefined> {
  const presets = currentPresets();
  const last = context.globalState.get<string>(LAST_PRESET_KEY);
  const items = Object.entries(presets).map(([id, preset]) => ({
    label: preset.label ?? id,
    description: id === last ? `${id} · last used` : id,
    id,
  }));
  const picked = await vscode.window.showQuickPick(items, { placeHolder });
  return picked?.id;
}

function indexWorkspace(): WorkspaceIndex {
  const roots = (vscode.workspace.workspaceFolders ?? []).map((folder) => folder.uri.fsPath);
  return buildIndex(roots);
}

async function resolveTarget(uri?: vscode.Uri): Promise<string | undefined> {
  if (uri?.fsPath) {
    return uri.fsPath;
  }
  const active = vscode.window.activeTextEditor?.document.uri.fsPath;
  if (active) {
    const index = indexWorkspace();
    if (findComponent(index, active)) {
      return active;
    }
  }
  if (lastComponentPath) {
    return lastComponentPath;
  }
  const index = indexWorkspace();
  if (index.components.length === 0) {
    return undefined;
  }
  return pickComponent(undefined, index);
}

/** The component directory of the active editor's file, if it belongs to one. */
function activeComponentDir(): string | undefined {
  const active = vscode.window.activeTextEditor?.document.uri.fsPath;
  return active ? findComponent(indexWorkspace(), active)?.dir : undefined;
}

/**
 * Quick pick of the workspace components, filtered as the user types the name.
 * The component of the active editor, if any, comes first.
 */
async function pickComponent(currentDir?: string, index = indexWorkspace()): Promise<string | undefined> {
  if (index.components.length === 0) {
    void vscode.window.showInformationMessage("No WebObjects component found in the workspace.");
    return undefined;
  }
  const sorted = index.components
    .slice()
    .sort((a, b) => Number(b.dir === currentDir) - Number(a.dir === currentDir) || a.name.localeCompare(b.name) || a.dir.localeCompare(b.dir));
  const picked = await vscode.window.showQuickPick(
    sorted.map((item) => ({
      label: `$(symbol-class) ${item.name}`,
      description: item.dir === currentDir ? "current component" : vscode.workspace.asRelativePath(path.dirname(item.dir)),
      dir: item.dir,
    })),
    { placeHolder: "Type a component name to open", matchOnDescription: true },
  );
  return picked?.dir;
}

async function openComponent(
  context: vscode.ExtensionContext,
  uri?: vscode.Uri,
  presetOverride?: string,
): Promise<void> {
  const target = await resolveTarget(uri);
  if (!target) {
    void vscode.window.showInformationMessage("No WebObjects component found to open.");
    return;
  }
  const index = indexWorkspace();
  const component = findComponent(index, target);
  if (!component) {
    void vscode.window.showInformationMessage("No WebObjects component found for this file.");
    return;
  }
  const files = filesForComponent(index, component);
  const settings = readSettings();
  const presets = resolvePresets(settings.presets);
  const presetId =
    presetOverride ??
    choosePresetId({
      activePreset: settings.activePreset,
      rememberLast: settings.rememberLast,
      lastPreset: context.globalState.get<string>(LAST_PRESET_KEY),
      presets,
    });
  const preset = presets[presetId] ?? presets.default ?? BUILTIN_PRESETS.default;
  const planned = planLayout(presetId, preset, files);
  if (!planned || planned.leaves.length === 0) {
    void vscode.window.showInformationMessage(`Component ${component.name} has no files to open.`);
    return;
  }
  lastComponentPath = component.dir;
  await applyLayout(planned, files.html ?? planned.leaves[0].files[0], target);
}

async function applyLayout(
  planned: PlannedLayout,
  focusFile: string | undefined,
  invokedFrom: string,
): Promise<void> {
  lastApplied = planned.tree;
  await vscode.commands.executeCommand("vscode.setEditorLayout", planned.editorLayout);
  const focusCandidate = planned.leaves
    .flatMap((leaf) => leaf.files)
    .find((file) => path.resolve(file) === path.resolve(invokedFrom));
  const preferred = focusCandidate ?? focusFile;

  for (let i = 0; i < planned.leaves.length; i += 1) {
    const leaf = planned.leaves[i];
    const column = (i + 1) as vscode.ViewColumn;
    for (let j = 0; j < leaf.files.length; j += 1) {
      const file = leaf.files[j];
      const document = await vscode.workspace.openTextDocument(vscode.Uri.file(file));
      await vscode.window.showTextDocument(document, {
        viewColumn: column,
        preview: false,
        preserveFocus: preferred ? path.resolve(file) !== path.resolve(preferred) : !(i === 0 && j === 0),
      });
    }
  }
  if (preferred) {
    const document = await vscode.workspace.openTextDocument(vscode.Uri.file(preferred));
    const leafIndex = planned.leaves.findIndex((leaf) =>
      leaf.files.some((file) => path.resolve(file) === path.resolve(preferred)),
    );
    await vscode.window.showTextDocument(document, {
      viewColumn: ((leafIndex >= 0 ? leafIndex : 0) + 1) as vscode.ViewColumn,
      preview: false,
      preserveFocus: false,
    });
  }
}

async function saveCurrentLayout(context: vscode.ExtensionContext): Promise<void> {
  const index = indexWorkspace();
  const active = vscode.window.activeTextEditor?.document.uri.fsPath ?? lastComponentPath;
  const component = active ? findComponent(index, active) : undefined;
  if (!component) {
    void vscode.window.showInformationMessage("Open a component before saving its layout.");
    return;
  }
  const files = filesForComponent(index, component);
  const groups = vscode.window.tabGroups.all
    .slice()
    .sort((a, b) => a.viewColumn - b.viewColumn)
    .map((group) => {
      const roles: ComponentRole[] = [];
      for (const tab of group.tabs) {
        const input = tab.input;
        if (!(input instanceof vscode.TabInputText)) {
          continue;
        }
        const role = roleOfFile(input.uri.fsPath, files);
        if (role && !roles.includes(role)) {
          const belongs =
            roleOfFile(input.uri.fsPath, files) !== undefined &&
            (sameComponentFile(input.uri.fsPath, files) || roleOfKnown(input.uri.fsPath, files));
          if (belongs && !roles.includes(role)) {
            roles.push(role);
          }
        }
      }
      return roles;
    })
    .filter((roles) => roles.length > 0);

  if (groups.length === 0) {
    void vscode.window.showInformationMessage("No component files are open to save as a layout.");
    return;
  }

  const name = await vscode.window.showInputBox({
    prompt: "Name for this component layout preset",
    placeHolder: "my-layout",
    validateInput: (value) => (value.trim() ? undefined : "Enter a preset name"),
  });
  if (!name) {
    return;
  }
  const id = name.trim().replace(/\s+/g, "-");
  const preset = presetFromOpenGroups(groups, lastApplied);
  preset.label = name.trim();

  const config = vscode.workspace.getConfiguration("wolips");
  const current = config.get<Record<string, unknown>>("componentLayout") ?? {};
  const presets = {
    ...((current.presets as Record<string, unknown> | undefined) ?? {}),
    [id]: preset,
  };
  await config.update(
    "componentLayout",
    { ...current, presets, activePreset: id },
    vscode.ConfigurationTarget.Global,
  );
  await context.globalState.update(LAST_PRESET_KEY, id);
  void vscode.window.showInformationMessage(`Saved component layout preset "${id}".`);
}

function sameComponentFile(file: string, files: ReturnType<typeof filesForComponent>): boolean {
  return roleOfKnown(file, files);
}

function roleOfKnown(file: string, files: ReturnType<typeof filesForComponent>): boolean {
  const resolved = path.resolve(file);
  const known = [files.html, files.wod, files.java, files.woo, files.api, ...(files.extraHtml ?? [])]
    .filter((item): item is string => Boolean(item))
    .map((item) => path.resolve(item));
  return known.includes(resolved);
}
