import * as fs from "fs";
import * as path from "path";
import { resolveTagClassName } from "./aliases";
import {
  classChain,
  componentForFile,
  findClass,
  javaForComponent,
  WorkspaceIndex,
} from "./componentIndex";
import { parseHtml } from "./htmlParser";
import { findMember, ownerOf } from "./kvc";
import { contains, OffsetRange } from "./text";
import { parseWod, WodSegment } from "./wodParser";

export interface TargetLocation {
  file: string;
  range: OffsetRange;
}

export type FileText = (file: string) => string | undefined;

export interface ResolveOptions {
  /** Include targets for WO tag names and WOD types, which open a Java class. */
  includeTypes?: boolean;
}

export function readDisk(file: string): string | undefined {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return undefined;
  }
}

export function resolveDefinition(
  index: WorkspaceIndex,
  file: string,
  text: string,
  offset: number,
  read: FileText = readDisk,
  options: ResolveOptions = {},
): TargetLocation[] {
  const includeTypes = options.includeTypes !== false;
  const lower = file.toLowerCase();
  if (lower.endsWith(".wod")) {
    return resolveWod(index, file, text, offset, read, includeTypes);
  }
  if (lower.endsWith(".html") || lower.endsWith(".htm")) {
    return resolveHtml(index, file, text, offset, read, includeTypes);
  }
  return [];
}

function resolveHtml(
  index: WorkspaceIndex,
  file: string,
  text: string,
  offset: number,
  read: FileText,
  includeTypes: boolean,
): TargetLocation[] {
  const model = parseHtml(text);
  const nameHit = model.names.find((item) => contains(item.range, offset) || contains(item.attributeRange, offset));
  if (nameHit) {
    const component = componentForFile(index, file);
    const wodPath = component?.wod ?? siblingWod(file);
    if (!wodPath) {
      return [];
    }
    const wodText = sameFile(wodPath, file) ? text : read(wodPath);
    if (wodText === undefined) {
      return [];
    }
    const declaration = parseWod(wodText).find((item) => item.name === nameHit.name);
    if (!declaration) {
      return [];
    }
    return [{ file: wodPath, range: declaration.nameRange }];
  }

  const binding = model.bindings.find(
    (item) => contains(item.range, offset) || item.segments.some((segment) => contains(segment, offset)),
  );
  if (binding) {
    return resolveKeyPath(index, file, binding.segments, offset, read);
  }

  const tag = includeTypes ? model.tags.find((item) => contains(item.range, offset)) : undefined;
  if (tag) {
    const className = resolveTagClassName(tag.localName);
    const found = findClass(index, className, file);
    if (!found) {
      return [];
    }
    return [{ file: found.file, range: found.model.nameRange }];
  }
  return [];
}

function resolveWod(
  index: WorkspaceIndex,
  file: string,
  text: string,
  offset: number,
  read: FileText,
  includeTypes: boolean,
): TargetLocation[] {
  const declarations = parseWod(text);
  for (const declaration of declarations) {
    if (contains(declaration.nameRange, offset)) {
      return htmlUsagesOfName(index, file, declaration.name, read);
    }
    if (contains(declaration.typeRange, offset)) {
      if (!includeTypes) {
        return [];
      }
      const found = findClass(index, declaration.type, file);
      if (!found) {
        return [];
      }
      return [{ file: found.file, range: found.model.nameRange }];
    }
    for (const binding of declaration.bindings) {
      const onKey = contains(binding.keyRange, offset);
      const onValue = contains(binding.valueRange, offset) || binding.segments.some((segment) => contains(segment, offset));
      if (!onKey && !onValue) {
        continue;
      }
      if (binding.kind !== "keypath" && binding.kind !== "form") {
        return [];
      }
      if (binding.segments.length === 0) {
        return [];
      }
      const segmentOffset = onKey ? binding.segments[binding.segments.length - 1].start : offset;
      return resolveKeyPath(index, file, binding.segments, segmentOffset, read, onKey);
    }
  }
  return [];
}

function htmlUsagesOfName(index: WorkspaceIndex, wodFile: string, name: string, read: FileText): TargetLocation[] {
  const component = componentForFile(index, wodFile);
  const htmlFiles = component?.html ?? siblingHtml(wodFile);
  const hits: TargetLocation[] = [];
  for (const html of htmlFiles) {
    const htmlText = read(html);
    if (htmlText === undefined) {
      continue;
    }
    for (const item of parseHtml(htmlText).names) {
      if (item.name === name) {
        hits.push({ file: html, range: item.range });
      }
    }
  }
  return hits;
}

function resolveKeyPath(
  index: WorkspaceIndex,
  file: string,
  segments: WodSegment[],
  offset: number,
  read: FileText,
  useLast = false,
): TargetLocation[] {
  if (segments.length === 0) {
    return [];
  }
  let segmentIndex = useLast ? segments.length - 1 : segments.findIndex((segment) => contains(segment, offset));
  if (segmentIndex < 0) {
    segmentIndex = 0;
  }
  const component = componentForFile(index, file);
  if (!component) {
    return [];
  }
  const java = javaForComponent(index, component);
  if (!java) {
    return [];
  }
  let chain = classChain(index, java);
  for (let i = 0; i <= segmentIndex; i += 1) {
    const models = chain.map((item) => item.model);
    // Refresh member lists from current text when the class file is the one being edited.
    const member = findMember(models, segments[i].text);
    if (!member) {
      return [];
    }
    const owner = ownerOf(models, member);
    const ownerFile = chain.find((item) => item.model === owner)?.file ?? java.file;
    if (i === segmentIndex) {
      return [{ file: ownerFile, range: member.nameRange }];
    }
    const next = findClass(index, member.typeName, ownerFile);
    if (!next) {
      return [];
    }
    chain = classChain(index, next);
  }
  return [];
}

function siblingWod(file: string): string | undefined {
  const dir = path.dirname(file);
  const base = path.basename(dir).endsWith(".wo")
    ? path.basename(dir).slice(0, -3)
    : path.basename(file).replace(/\.[^.]+$/, "");
  const candidate = path.join(dir, `${base}.wod`);
  return fs.existsSync(candidate) ? candidate : undefined;
}

function siblingHtml(file: string): string[] {
  const dir = path.dirname(file);
  try {
    return fs.readdirSync(dir).filter((item) => /\.html?$/i.test(item)).map((item) => path.join(dir, item));
  } catch {
    return [];
  }
}

function sameFile(a: string, b: string): boolean {
  return path.resolve(a) === path.resolve(b);
}
