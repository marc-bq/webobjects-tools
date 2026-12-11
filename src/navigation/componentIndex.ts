import * as fs from "fs";
import * as path from "path";
import { ElementDefinition, readApi } from "./elements";
import { JavaClassModel, parseJava } from "./javaParser";

const SKIP = new Set(["target", "build", "out", "node_modules", ".git", ".vscode-test", "dist", ".gradle"]);

export interface ComponentRecord {
  name: string;
  dir: string;
  html: string[];
  wod?: string;
}

export interface JavaRecord {
  file: string;
  classes: JavaClassModel[];
}

export interface WorkspaceIndex {
  components: ComponentRecord[];
  javaFiles: JavaRecord[];
  /** .api files of the workspace, read on first use. */
  apiFiles: string[];
  apiCache?: Map<string, ElementDefinition | null>;
}

export function buildIndex(roots: string[]): WorkspaceIndex {
  const components: ComponentRecord[] = [];
  const javaFiles: JavaRecord[] = [];
  const apiFiles: string[] = [];
  for (const root of roots) {
    walk(root, components, javaFiles, apiFiles);
  }
  for (const component of components) {
    component.html.sort();
  }
  return { components, javaFiles, apiFiles };
}

function walk(dir: string, components: ComponentRecord[], javaFiles: JavaRecord[], apiFiles: string[]): void {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  const base = path.basename(dir);
  if (base.endsWith(".wo") && !SKIP.has(base)) {
    components.push(readComponent(dir, base.slice(0, -3)));
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP.has(entry.name) || entry.name.startsWith(".")) {
        continue;
      }
      walk(full, components, javaFiles, apiFiles);
      continue;
    }
    if (entry.isFile() && entry.name.endsWith(".api")) {
      apiFiles.push(full);
      continue;
    }
    if (entry.isFile() && entry.name.endsWith(".java")) {
      try {
        const text = fs.readFileSync(full, "utf8");
        javaFiles.push({ file: full, classes: parseJava(text) });
      } catch {
        // Ignore unreadable sources.
      }
    }
  }
  // Inline templates that sit next to a same-named .wod or .java, outside a .wo bundle.
  if (!base.endsWith(".wo")) {
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith(".html")) {
        continue;
      }
      const name = entry.name.slice(0, -5);
      const wod = path.join(dir, `${name}.wod`);
      const hasSibling = fs.existsSync(wod) || javaFiles.some((item) => path.basename(item.file) === `${name}.java`);
      if (!hasSibling) {
        continue;
      }
      if (components.some((item) => item.dir === dir && item.name === name)) {
        continue;
      }
      components.push({
        name,
        dir,
        html: [path.join(dir, entry.name)],
        wod: fs.existsSync(wod) ? wod : undefined,
      });
    }
  }
}

function readComponent(dir: string, name: string): ComponentRecord {
  let entries: string[] = [];
  try {
    entries = fs.readdirSync(dir);
  } catch {
    entries = [];
  }
  const html = entries
    .filter((item) => /\.html?$/i.test(item))
    .map((item) => path.join(dir, item));
  const preferred = path.join(dir, `${name}.wod`);
  const wod = fs.existsSync(preferred)
    ? preferred
    : entries.filter((item) => item.endsWith(".wod")).map((item) => path.join(dir, item))[0];
  return { name, dir, html, wod };
}

export function componentForFile(index: WorkspaceIndex, file: string): ComponentRecord | undefined {
  const resolved = path.resolve(file);
  const direct = index.components.find(
    (item) =>
      item.html.some((html) => path.resolve(html) === resolved) ||
      (item.wod !== undefined && path.resolve(item.wod) === resolved),
  );
  if (direct) {
    return direct;
  }
  const dir = path.dirname(resolved);
  const parent = path.basename(dir);
  if (parent.endsWith(".wo")) {
    return index.components.find((item) => path.resolve(item.dir) === path.resolve(dir));
  }
  const base = path.basename(resolved).replace(/\.[^.]+$/, "");
  const sameDir = index.components.find((item) => item.name === base && path.resolve(item.dir) === path.resolve(dir));
  if (sameDir) {
    return sameDir;
  }
  return undefined;
}

export function componentsForJava(index: WorkspaceIndex, javaFile: string): ComponentRecord[] {
  const record = index.javaFiles.find((item) => path.resolve(item.file) === path.resolve(javaFile));
  const names = new Set<string>();
  if (record) {
    for (const cls of record.classes) {
      names.add(cls.name);
    }
  }
  names.add(path.basename(javaFile, ".java"));
  const matches = index.components.filter((item) => names.has(item.name));
  return matches.sort((a, b) => affinity(javaFile, b.dir) - affinity(javaFile, a.dir));
}

export function affinity(from: string, candidate: string): number {
  const a = path.resolve(from).split(path.sep);
  const b = path.resolve(candidate).split(path.sep);
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) {
    i += 1;
  }
  return i;
}

export function findClass(
  index: WorkspaceIndex,
  simpleName: string,
  near: string,
): { file: string; model: JavaClassModel } | undefined {
  const wanted = simpleName.includes(".") ? simpleName.slice(simpleName.lastIndexOf(".") + 1) : simpleName;
  const hits: Array<{ file: string; model: JavaClassModel; score: number }> = [];
  for (const javaFile of index.javaFiles) {
    for (const model of javaFile.classes) {
      if (model.name === wanted) {
        hits.push({ file: javaFile.file, model, score: affinity(near, javaFile.file) });
      }
    }
  }
  hits.sort((a, b) => b.score - a.score);
  return hits[0];
}

export function classChain(
  index: WorkspaceIndex,
  start: { file: string; model: JavaClassModel },
): Array<{ file: string; model: JavaClassModel }> {
  const chain = [start];
  const seen = new Set<string>([`${start.file}#${start.model.name}`]);
  let current = start;
  for (let depth = 0; depth < 12; depth += 1) {
    const superName = current.model.superName;
    if (!superName) {
      break;
    }
    const found = findClass(index, superName, current.file);
    if (!found) {
      break;
    }
    const key = `${found.file}#${found.model.name}`;
    if (seen.has(key)) {
      break;
    }
    seen.add(key);
    chain.push(found);
    current = found;
  }
  return chain;
}

export function javaForComponent(
  index: WorkspaceIndex,
  component: ComponentRecord,
): { file: string; model: JavaClassModel } | undefined {
  return findClass(index, component.name, component.dir);
}

/** Names of every element a template can use: workspace components, .api definitions, and Java classes named in .api files. */
export function workspaceElementNames(index: WorkspaceIndex): string[] {
  const names = new Set<string>();
  for (const component of index.components) {
    names.add(component.name);
  }
  for (const file of index.apiFiles) {
    names.add(path.basename(file).replace(/\.api$/i, ""));
  }
  return [...names].sort();
}

/** The .api definition of an element in the workspace, nearest to `near` when several exist. */
export function apiDefinition(index: WorkspaceIndex, name: string, near: string): ElementDefinition | undefined {
  const cache = (index.apiCache ??= new Map());
  const candidates = index.apiFiles
    .filter((file) => path.basename(file).replace(/\.api$/i, "") === name)
    .sort((a, b) => affinity(near, b) - affinity(near, a));
  for (const file of candidates) {
    if (!cache.has(file)) {
      cache.set(file, readApi(file) ?? null);
    }
    const definition = cache.get(file);
    if (definition) {
      return definition;
    }
  }
  return undefined;
}
