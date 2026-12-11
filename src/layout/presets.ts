export type ComponentRole = "html" | "wod" | "java" | "woo" | "api";

export interface LayoutLeaf {
  role?: ComponentRole;
  roles?: ComponentRole[];
  size?: number;
}

export interface LayoutBranch {
  size?: number;
  orientation?: "horizontal" | "vertical";
  groups: LayoutNode[];
}

export type LayoutNode = LayoutLeaf | LayoutBranch;

export interface LayoutPreset {
  label?: string;
  orientation?: "horizontal" | "vertical";
  groups: LayoutNode[];
}

export interface ComponentFiles {
  html?: string;
  wod?: string;
  java?: string;
  woo?: string;
  api?: string;
  extraHtml?: string[];
}

export interface EditorGroupLayout {
  orientation: 0 | 1;
  groups: EditorGroupNode[];
}

export interface EditorGroupNode {
  size?: number;
  groups?: EditorGroupNode[];
}

export interface PlannedLeaf {
  files: string[];
  roles: ComponentRole[];
  size?: number;
}

export interface PlannedLayout {
  presetId: string;
  tree: LayoutPreset;
  editorLayout: EditorGroupLayout;
  leaves: PlannedLeaf[];
}

const ROLES: ComponentRole[] = ["html", "wod", "java", "woo", "api"];

export const BUILTIN_PRESETS: Record<string, LayoutPreset> = {
  default: {
    label: "HTML over WOD, Java on the right",
    orientation: "horizontal",
    groups: [
      {
        size: 0.55,
        groups: [
          { role: "html", size: 0.72 },
          { role: "wod", size: 0.28 },
        ],
      },
      { role: "java", size: 0.45 },
    ],
  },
  "html-java": {
    label: "HTML on the left, Java on the right",
    orientation: "horizontal",
    groups: [
      { role: "html", size: 0.55 },
      { role: "java", size: 0.45 },
    ],
  },
  "html-wod-java-columns": {
    label: "HTML, WOD, and Java in three columns",
    orientation: "horizontal",
    groups: [
      { role: "html", size: 0.4 },
      { role: "wod", size: 0.3 },
      { role: "java", size: 0.3 },
    ],
  },
  "java-left": {
    label: "Java on the left, HTML over WOD on the right",
    orientation: "horizontal",
    groups: [
      { role: "java", size: 0.45 },
      {
        size: 0.55,
        groups: [
          { role: "html", size: 0.72 },
          { role: "wod", size: 0.28 },
        ],
      },
    ],
  },
  stacked: {
    label: "HTML, WOD, and Java stacked",
    orientation: "vertical",
    groups: [
      { role: "html", size: 0.45 },
      { role: "wod", size: 0.25 },
      { role: "java", size: 0.3 },
    ],
  },
};

export function isBranch(node: LayoutNode): node is LayoutBranch {
  return Array.isArray((node as LayoutBranch).groups);
}

export function parsePreset(value: unknown): LayoutPreset | undefined {
  if (!value || typeof value !== "object") {
    return undefined;
  }
  const raw = value as { label?: unknown; orientation?: unknown; groups?: unknown };
  if (!Array.isArray(raw.groups) || raw.groups.length === 0) {
    return undefined;
  }
  const groups = raw.groups.map(parseNode).filter((node): node is LayoutNode => node !== undefined);
  if (groups.length === 0) {
    return undefined;
  }
  const preset: LayoutPreset = { groups };
  if (typeof raw.label === "string") {
    preset.label = raw.label;
  }
  if (raw.orientation === "horizontal" || raw.orientation === "vertical") {
    preset.orientation = raw.orientation;
  }
  return preset;
}

function parseNode(value: unknown): LayoutNode | undefined {
  if (!value || typeof value !== "object") {
    return undefined;
  }
  const raw = value as {
    role?: unknown;
    roles?: unknown;
    size?: unknown;
    orientation?: unknown;
    groups?: unknown;
  };
  const size = typeof raw.size === "number" && Number.isFinite(raw.size) ? raw.size : undefined;
  if (Array.isArray(raw.groups)) {
    const groups = raw.groups.map(parseNode).filter((node): node is LayoutNode => node !== undefined);
    if (groups.length === 0) {
      return undefined;
    }
    const branch: LayoutBranch = { groups };
    if (size !== undefined) {
      branch.size = size;
    }
    if (raw.orientation === "horizontal" || raw.orientation === "vertical") {
      branch.orientation = raw.orientation;
    }
    return branch;
  }
  const roles = Array.isArray(raw.roles)
    ? raw.roles.filter((role): role is ComponentRole => isRole(role))
    : [];
  const role = isRole(raw.role) ? raw.role : undefined;
  if (!role && roles.length === 0) {
    return undefined;
  }
  const leaf: LayoutLeaf = {};
  if (role) {
    leaf.role = role;
  }
  if (roles.length > 0) {
    leaf.roles = roles;
  }
  if (size !== undefined) {
    leaf.size = size;
  }
  return leaf;
}

function isRole(value: unknown): value is ComponentRole {
  return typeof value === "string" && (ROLES as string[]).includes(value);
}

export function resolvePresets(userPresets: unknown): Record<string, LayoutPreset> {
  const merged: Record<string, LayoutPreset> = { ...BUILTIN_PRESETS };
  if (!userPresets || typeof userPresets !== "object") {
    return merged;
  }
  for (const [id, value] of Object.entries(userPresets as Record<string, unknown>)) {
    const parsed = parsePreset(value);
    if (parsed && id.trim()) {
      merged[id] = parsed;
    }
  }
  return merged;
}

export function choosePresetId(options: {
  activePreset?: string;
  rememberLast: boolean;
  lastPreset?: string;
  presets: Record<string, LayoutPreset>;
}): string {
  if (options.rememberLast && options.lastPreset && options.presets[options.lastPreset]) {
    return options.lastPreset;
  }
  if (options.activePreset && options.presets[options.activePreset]) {
    return options.activePreset;
  }
  return "default";
}

function rolesOf(leaf: LayoutLeaf): ComponentRole[] {
  const roles: ComponentRole[] = [];
  if (leaf.role) {
    roles.push(leaf.role);
  }
  for (const role of leaf.roles ?? []) {
    if (!roles.includes(role)) {
      roles.push(role);
    }
  }
  return roles;
}

function fileFor(files: ComponentFiles, role: ComponentRole): string | undefined {
  return files[role];
}

function pruneNode(node: LayoutNode, files: ComponentFiles): LayoutNode | undefined {
  if (!isBranch(node)) {
    const roles = rolesOf(node).filter((role) => fileFor(files, role));
    if (roles.length === 0) {
      return undefined;
    }
    const leaf: LayoutLeaf = { roles };
    if (roles.length === 1) {
      leaf.role = roles[0];
    }
    if (node.size !== undefined) {
      leaf.size = node.size;
    }
    return leaf;
  }
  const groups = node.groups
    .map((child) => pruneNode(child, files))
    .filter((child): child is LayoutNode => child !== undefined);
  if (groups.length === 0) {
    return undefined;
  }
  if (groups.length === 1) {
    const only = groups[0];
    if (node.size !== undefined && only.size === undefined) {
      return { ...only, size: node.size };
    }
    return only;
  }
  const branch: LayoutBranch = { groups };
  if (node.size !== undefined) {
    branch.size = node.size;
  }
  if (node.orientation) {
    branch.orientation = node.orientation;
  }
  return branch;
}

export function prunePreset(preset: LayoutPreset, files: ComponentFiles): LayoutPreset | undefined {
  const groups = preset.groups
    .map((child) => pruneNode(child, files))
    .filter((child): child is LayoutNode => child !== undefined);
  if (groups.length === 0) {
    return undefined;
  }
  if (groups.length === 1 && isBranch(groups[0])) {
    const only = groups[0];
    return {
      label: preset.label,
      orientation: only.orientation ?? preset.orientation ?? "horizontal",
      groups: only.groups,
    };
  }
  return {
    label: preset.label,
    orientation: preset.orientation ?? "horizontal",
    groups,
  };
}

function toGroupNode(node: LayoutNode): EditorGroupNode {
  if (!isBranch(node)) {
    return node.size !== undefined ? { size: node.size } : {};
  }
  const group: EditorGroupNode = { groups: node.groups.map(toGroupNode) };
  if (node.size !== undefined) {
    group.size = node.size;
  }
  return group;
}

function collectLeaves(node: LayoutNode, files: ComponentFiles, leaves: PlannedLeaf[]): void {
  if (!isBranch(node)) {
    const roles = rolesOf(node).filter((role) => fileFor(files, role));
    const paths = roles.map((role) => fileFor(files, role)!);
    if (roles.includes("html") && files.extraHtml) {
      for (const extra of files.extraHtml) {
        if (!paths.includes(extra)) {
          paths.push(extra);
        }
      }
    }
    leaves.push({ files: paths, roles, size: node.size });
    return;
  }
  for (const child of node.groups) {
    collectLeaves(child, files, leaves);
  }
}

export function planLayout(presetId: string, preset: LayoutPreset, files: ComponentFiles): PlannedLayout | undefined {
  const pruned = prunePreset(preset, files);
  if (!pruned) {
    return undefined;
  }
  const leaves: PlannedLeaf[] = [];
  if (pruned.groups.length === 1 && !isBranch(pruned.groups[0])) {
    collectLeaves(pruned.groups[0], files, leaves);
    return {
      presetId,
      tree: pruned,
      editorLayout: { orientation: 0, groups: [{}] },
      leaves,
    };
  }
  for (const group of pruned.groups) {
    collectLeaves(group, files, leaves);
  }
  const editorLayout: EditorGroupLayout = {
    orientation: pruned.orientation === "vertical" ? 1 : 0,
    groups: pruned.groups.map(toGroupNode),
  };
  if (pruned.groups.length === 1) {
    editorLayout.groups = [{ groups: pruned.groups.map(toGroupNode)[0].groups ?? [{}] }];
  }
  return { presetId, tree: pruned, editorLayout, leaves };
}

export function leafCount(preset: LayoutPreset): number {
  let count = 0;
  const walk = (node: LayoutNode): void => {
    if (!isBranch(node)) {
      count += 1;
      return;
    }
    for (const child of node.groups) {
      walk(child);
    }
  };
  for (const group of preset.groups) {
    walk(group);
  }
  return count;
}

function assignRoles(node: LayoutNode, groups: ComponentRole[][], cursor: { index: number }): LayoutNode {
  if (!isBranch(node)) {
    const roles = groups[cursor.index] ?? [];
    cursor.index += 1;
    const leaf: LayoutLeaf = {};
    if (roles.length === 1) {
      leaf.role = roles[0];
    } else if (roles.length > 1) {
      leaf.roles = roles;
    } else if (!isBranch(node) && node.role) {
      leaf.role = node.role;
    }
    if (node.size !== undefined) {
      leaf.size = node.size;
    }
    return leaf.role || leaf.roles ? leaf : { role: "html", size: node.size };
  }
  return {
    size: node.size,
    orientation: node.orientation,
    groups: node.groups.map((child) => assignRoles(child, groups, cursor)),
  };
}

export function presetFromOpenGroups(
  groups: ComponentRole[][],
  previous?: LayoutPreset,
): LayoutPreset {
  const usable = groups.filter((roles) => roles.length > 0);
  if (previous && leafCount(previous) === usable.length && usable.length > 0) {
    const cursor = { index: 0 };
    return {
      label: previous.label,
      orientation: previous.orientation ?? "horizontal",
      groups: previous.groups.map((node) => assignRoles(node, usable, cursor)),
    };
  }
  if (usable.length <= 1) {
    const roles = usable[0] ?? ["html"];
    return {
      orientation: "horizontal",
      groups: [roles.length === 1 ? { role: roles[0] } : { roles }],
    };
  }
  const rolesFlat = usable.map((roles) => roles[0]);
  if (
    usable.length === 3 &&
    rolesFlat[0] === "html" &&
    rolesFlat[1] === "wod" &&
    rolesFlat[2] === "java"
  ) {
    return {
      label: BUILTIN_PRESETS.default.label,
      orientation: "horizontal",
      groups: BUILTIN_PRESETS.default.groups.map((node) => structuredClone(node)),
    };
  }
  return {
    orientation: "horizontal",
    groups: usable.map((roles) => (roles.length === 1 ? { role: roles[0] } : { roles })),
  };
}

export function roleOfFile(
  file: string,
  files: ComponentFiles,
): ComponentRole | undefined {
  const resolved = file;
  if (files.html && samePath(resolved, files.html)) {
    return "html";
  }
  if (files.extraHtml?.some((item) => samePath(resolved, item))) {
    return "html";
  }
  if (files.wod && samePath(resolved, files.wod)) {
    return "wod";
  }
  if (files.java && samePath(resolved, files.java)) {
    return "java";
  }
  if (files.woo && samePath(resolved, files.woo)) {
    return "woo";
  }
  if (files.api && samePath(resolved, files.api)) {
    return "api";
  }
  const lower = resolved.toLowerCase();
  if (lower.endsWith(".wod")) {
    return "wod";
  }
  if (lower.endsWith(".woo")) {
    return "woo";
  }
  if (lower.endsWith(".api")) {
    return "api";
  }
  if (lower.endsWith(".java")) {
    return "java";
  }
  if (lower.endsWith(".html") || lower.endsWith(".htm")) {
    return "html";
  }
  return undefined;
}

function samePath(a: string, b: string): boolean {
  return a === b;
}
