import * as fs from "fs";
import * as path from "path";
import { ComponentRecord, componentForFile, javaForComponent, WorkspaceIndex } from "../navigation/componentIndex";
import { parseHtml } from "../navigation/htmlParser";
import { FileText, readDisk } from "../navigation/resolve";
import { contains, OffsetRange } from "../navigation/text";
import { parseWod } from "../navigation/wodParser";

export interface TextEdit {
  file: string;
  range: OffsetRange;
  text: string;
}

export interface FileRename {
  from: string;
  to: string;
}

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** The declaration name under the cursor in a .wod or HTML file, which F2 can rename. */
export function declarationNameAt(file: string, text: string, offset: number): { name: string; range: OffsetRange } | undefined {
  const lower = file.toLowerCase();
  if (lower.endsWith(".wod")) {
    const declaration = parseWod(text).find((item) => contains(item.nameRange, offset));
    return declaration && { name: declaration.name, range: declaration.nameRange };
  }
  if (lower.endsWith(".html") || lower.endsWith(".htm")) {
    const item = parseHtml(text).names.find((name) => contains(name.range, offset));
    return item && { name: item.name, range: item.range };
  }
  return undefined;
}

/** Edits that rename a WOD declaration and the <webobject name> tags that use it. */
export function renameDeclaration(
  index: WorkspaceIndex,
  file: string,
  text: string,
  offset: number,
  newName: string,
  read: FileText = readDisk,
): TextEdit[] {
  const at = declarationNameAt(file, text, offset);
  if (!at) {
    return [];
  }
  if (!IDENT.test(newName)) {
    throw new Error(`'${newName}' is not a valid declaration name`);
  }
  const component = componentForFile(index, file);
  const dir = path.dirname(file);
  const siblings = safeList(dir).map((item) => path.join(dir, item));
  const isWod = file.toLowerCase().endsWith(".wod");
  const wod = component?.wod ?? (isWod ? file : siblings.find((item) => item.toLowerCase().endsWith(".wod")));
  const htmlFiles = component?.html ?? (isWod ? siblings.filter((item) => /\.html?$/i.test(item)) : [file]);
  const source = (other: string): string | undefined => (path.resolve(other) === path.resolve(file) ? text : read(other));
  const edits: TextEdit[] = [];
  if (wod) {
    const wodText = source(wod);
    if (wodText !== undefined) {
      const declarations = parseWod(wodText);
      if (newName !== at.name && declarations.some((item) => item.name === newName)) {
        throw new Error(`${path.basename(wod)} already declares '${newName}'`);
      }
      for (const declaration of declarations) {
        if (declaration.name === at.name) {
          edits.push({ file: wod, range: declaration.nameRange, text: newName });
        }
      }
    }
  }
  for (const html of htmlFiles) {
    const htmlText = source(html);
    if (htmlText === undefined) {
      continue;
    }
    for (const item of parseHtml(htmlText).names) {
      if (item.name === at.name) {
        edits.push({ file: html, range: item.range, text: newName });
      }
    }
  }
  return edits;
}

export interface ComponentRenamePlan {
  edits: TextEdit[];
  /** Applied in order, after the edits. */
  renames: FileRename[];
  /** The component's Java class file, renamed by the Java language support when it is available. */
  javaFile?: string;
  /** Range of the class name in the Java file, for the Java rename. */
  javaClassRange?: OffsetRange;
}

/**
 * Renaming a component: its bundle and the files in it, its .api file, the class name and
 * constructors in its Java file, WOD declarations of its type, and <wo:Name> tags in every template.
 */
export function planComponentRename(
  index: WorkspaceIndex,
  component: ComponentRecord,
  newName: string,
  read: FileText = readDisk,
): ComponentRenamePlan {
  const oldName = component.name;
  if (!IDENT.test(newName)) {
    throw new Error(`'${newName}' is not a valid component name`);
  }
  if (index.components.some((item) => item.name === newName && path.dirname(item.dir) === path.dirname(component.dir))) {
    throw new Error(`A component named ${newName} already exists next to ${oldName}`);
  }
  const edits: TextEdit[] = [];
  const renames: FileRename[] = [];

  for (const other of index.components) {
    if (other.wod) {
      const text = read(other.wod);
      if (text !== undefined) {
        for (const declaration of parseWod(text)) {
          if (declaration.type === oldName) {
            edits.push({ file: other.wod, range: declaration.typeRange, text: newName });
          }
        }
      }
    }
    for (const html of other.html) {
      const text = read(html);
      if (text === undefined) {
        continue;
      }
      const re = new RegExp(`<\\/?wo:(${oldName})(?=[\\s/>])`, "g");
      let match: RegExpExecArray | null;
      while ((match = re.exec(text))) {
        const start = match.index + match[0].length - oldName.length;
        edits.push({ file: html, range: { start, end: start + oldName.length }, text: newName });
      }
    }
  }

  const isBundle = path.basename(component.dir) === `${oldName}.wo`;
  const files = isBundle ? safeList(component.dir) : [];
  const beside = path.join(path.dirname(component.dir), `${oldName}.api`);
  for (const api of [path.join(component.dir, `${oldName}.api`), beside]) {
    const text = fs.existsSync(api) ? read(api) : undefined;
    if (text !== undefined) {
      const match = new RegExp(`(<wo\\b[^>]*\\bclass=["'])(${oldName})(["'])`).exec(text);
      if (match) {
        const start = match.index + match[1].length;
        edits.push({ file: api, range: { start, end: start + oldName.length }, text: newName });
      }
    }
  }
  if (isBundle) {
    for (const file of files) {
      const base = file.replace(/\.[^.]+$/, "");
      if (base === oldName) {
        renames.push({ from: path.join(component.dir, file), to: path.join(component.dir, newName + file.slice(oldName.length)) });
      }
    }
    renames.push({ from: component.dir, to: path.join(path.dirname(component.dir), `${newName}.wo`) });
  } else {
    for (const file of [...component.html, ...(component.wod ? [component.wod] : [])]) {
      if (path.basename(file).replace(/\.[^.]+$/, "") === oldName) {
        renames.push({ from: file, to: path.join(path.dirname(file), newName + path.extname(file)) });
      }
    }
  }
  if (fs.existsSync(beside)) {
    renames.push({ from: beside, to: path.join(path.dirname(beside), `${newName}.api`) });
  }

  const java = javaForComponent(index, component);
  return { edits, renames, javaFile: java?.file, javaClassRange: java?.model.nameRange };
}

/** The Java edits and file rename used when no Java language support can rename the class. */
export function fallbackJavaRename(javaFile: string, text: string, oldName: string, newName: string): { edits: TextEdit[]; rename?: FileRename } {
  const edits: TextEdit[] = [];
  const re = new RegExp(`\\b${oldName}\\b`, "g");
  let match: RegExpExecArray | null;
  while ((match = re.exec(text))) {
    const before = text.slice(Math.max(0, match.index - 40), match.index);
    const after = text.slice(match.index + oldName.length, match.index + oldName.length + 20);
    // The class declaration, constructors, and "Name.class" references.
    if (/\b(class|interface)\s+$/.test(before) || /^\s*\(/.test(after) || /^\.class\b/.test(after)) {
      edits.push({ file: javaFile, range: { start: match.index, end: match.index + oldName.length }, text: newName });
    }
  }
  const rename =
    path.basename(javaFile) === `${oldName}.java` ? { from: javaFile, to: path.join(path.dirname(javaFile), `${newName}.java`) } : undefined;
  return { edits, rename };
}

function safeList(dir: string): string[] {
  try {
    return fs.readdirSync(dir);
  } catch {
    return [];
  }
}
