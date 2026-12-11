import * as fs from "fs";
import * as path from "path";
import {
  ComponentRecord,
  WorkspaceIndex,
  componentForFile,
  componentsForJava,
  javaForComponent,
} from "../navigation/componentIndex";
import { ComponentFiles } from "./presets";

export function findComponent(
  index: WorkspaceIndex,
  target: string,
): ComponentRecord | undefined {
  const resolved = path.resolve(target);
  let stat: fs.Stats | undefined;
  try {
    stat = fs.statSync(resolved);
  } catch {
    stat = undefined;
  }
  if (stat?.isDirectory()) {
    const byDir = index.components.find((item) => path.resolve(item.dir) === resolved);
    if (byDir) {
      return byDir;
    }
    if (path.basename(resolved).endsWith(".wo")) {
      return index.components.find((item) => path.resolve(item.dir) === resolved);
    }
  }
  if (resolved.endsWith(".java")) {
    return componentsForJava(index, resolved)[0];
  }
  const direct = componentForFile(index, resolved);
  if (direct) {
    return direct;
  }
  const base = path.basename(resolved).replace(/\.[^.]+$/, "");
  return index.components.find((item) => item.name === base);
}

export function filesForComponent(index: WorkspaceIndex, component: ComponentRecord): ComponentFiles {
  const preferredName = `${component.name}.html`.toLowerCase();
  const html =
    component.html.find((item) => path.basename(item).toLowerCase() === preferredName) ??
    component.html.find((item) => /\.html$/i.test(item)) ??
    component.html[0];
  const extraHtml = component.html.filter((item) => item !== html);
  const files: ComponentFiles = {};
  if (html && fs.existsSync(html)) {
    files.html = html;
  }
  if (extraHtml.length > 0) {
    files.extraHtml = extraHtml.filter((item) => fs.existsSync(item));
  }
  if (component.wod && fs.existsSync(component.wod)) {
    files.wod = component.wod;
  }
  const java = javaForComponent(index, component);
  if (java && fs.existsSync(java.file)) {
    files.java = java.file;
  }
  const woo = firstExisting([
    path.join(component.dir, `${component.name}.woo`),
    ...listWithExt(component.dir, ".woo"),
  ]);
  if (woo) {
    files.woo = woo;
  }
  const api = firstExisting([
    path.join(component.dir, `${component.name}.api`),
    path.join(path.dirname(component.dir), `${component.name}.api`),
    ...listWithExt(component.dir, ".api"),
  ]);
  if (api) {
    files.api = api;
  }
  return files;
}

function listWithExt(dir: string, ext: string): string[] {
  try {
    return fs
      .readdirSync(dir)
      .filter((name) => name.toLowerCase().endsWith(ext))
      .map((name) => path.join(dir, name));
  } catch {
    return [];
  }
}

function firstExisting(candidates: string[]): string | undefined {
  return candidates.find((item) => fs.existsSync(item));
}
