import * as path from "path";
import {
  componentsForJava,
  findClass,
  javaForComponent,
  WorkspaceIndex,
} from "./componentIndex";
import { parseHtml } from "./htmlParser";
import { parseJava } from "./javaParser";
import { kvcNames } from "./kvc";
import { contains, OffsetRange } from "./text";
import { FileText, readDisk, TargetLocation } from "./resolve";
import { parseWod } from "./wodParser";

export interface JavaMemberHit {
  name: string;
  range: OffsetRange;
  className: string;
}

export function memberAt(text: string, offset: number): JavaMemberHit | undefined {
  const classes = parseJava(text);
  for (const cls of classes) {
    if (contains(cls.nameRange, offset)) {
      return { name: cls.name, range: cls.nameRange, className: cls.name };
    }
    for (const member of cls.members) {
      if (contains(member.nameRange, offset)) {
        return { name: member.name, range: member.nameRange, className: cls.name };
      }
    }
  }
  const word = wordAt(text, offset);
  if (!word) {
    return undefined;
  }
  return { name: word.text, range: word.range, className: classes[0]?.name ?? "" };
}

export function findBindingUsages(
  index: WorkspaceIndex,
  javaFile: string,
  javaText: string,
  offset: number,
  read: FileText = readDisk,
): TargetLocation[] {
  const member = memberAt(javaText, offset);
  if (!member) {
    return [];
  }
  const names = new Set(kvcNames(member.name));
  const related = relatedComponents(index, javaFile, member.className);
  const hits: TargetLocation[] = [];
  for (const component of related) {
    if (component.wod) {
      const wodText = read(component.wod);
      if (wodText !== undefined) {
        for (const declaration of parseWod(wodText)) {
          if (names.has(declaration.type) && declaration.type === member.name) {
            hits.push({ file: component.wod, range: declaration.typeRange });
          }
          for (const binding of declaration.bindings) {
            for (const segment of binding.segments) {
              if (names.has(segment.text)) {
                hits.push({ file: component.wod, range: { start: segment.start, end: segment.end } });
              }
            }
          }
        }
      }
    }
    for (const html of component.html) {
      const htmlText = read(html);
      if (htmlText === undefined) {
        continue;
      }
      const model = parseHtml(htmlText);
      for (const binding of model.bindings) {
        for (const segment of binding.segments) {
          if (names.has(segment.text)) {
            hits.push({ file: html, range: { start: segment.start, end: segment.end } });
          }
        }
      }
      if (member.name === member.className) {
        for (const tag of model.tags) {
          if (tag.localName === member.name) {
            hits.push({ file: html, range: tag.range });
          }
        }
      }
    }
  }
  return dedupe(hits);
}

export function usageCounts(index: WorkspaceIndex, javaFile: string, javaText: string, read: FileText = readDisk): Array<{ member: JavaMemberHit; count: number }> {
  const classes = parseJava(javaText);
  const result: Array<{ member: JavaMemberHit; count: number }> = [];
  for (const cls of classes) {
    const classHits = findBindingUsages(index, javaFile, javaText, cls.nameRange.start, read);
    if (classHits.length > 0) {
      result.push({ member: { name: cls.name, range: cls.nameRange, className: cls.name }, count: classHits.length });
    }
    for (const member of cls.members) {
      const hits = findBindingUsages(index, javaFile, javaText, member.nameRange.start, read);
      if (hits.length > 0) {
        result.push({
          member: { name: member.name, range: member.nameRange, className: cls.name },
          count: hits.length,
        });
      }
    }
  }
  return result;
}

function relatedComponents(index: WorkspaceIndex, javaFile: string, className: string) {
  const direct = componentsForJava(index, javaFile);
  const related = new Map(direct.map((item) => [item.dir, item]));
  for (const component of index.components) {
    const java = javaForComponent(index, component);
    if (!java) {
      continue;
    }
    if (java.model.name === className || extendsClass(index, java.file, java.model.superName, className)) {
      related.set(component.dir, component);
      continue;
    }
    if (referencesType(index, java.file, className)) {
      related.set(component.dir, component);
    }
  }
  // Prefer components in the same module when the same name exists elsewhere,
  // but nested types such as User are shared by the components that reference them.
  return [...related.values()].filter((component) => {
    if (!direct.some((item) => item.name === component.name)) {
      return true;
    }
    const nearest = direct.find((item) => item.name === component.name);
    return !nearest || path.resolve(nearest.dir) === path.resolve(component.dir) || component.name !== path.basename(javaFile, ".java");
  });
}

function extendsClass(index: WorkspaceIndex, file: string, superName: string | undefined, target: string): boolean {
  let current = superName;
  const seen = new Set<string>();
  for (let i = 0; i < 12 && current; i += 1) {
    const simple = current.includes(".") ? current.slice(current.lastIndexOf(".") + 1) : current;
    if (simple === target) {
      return true;
    }
    if (seen.has(simple)) {
      return false;
    }
    seen.add(simple);
    const found = findClass(index, simple, file);
    current = found?.model.superName;
    if (found) {
      file = found.file;
    }
  }
  return false;
}

function referencesType(index: WorkspaceIndex, javaFile: string, className: string): boolean {
  const record = index.javaFiles.find((item) => path.resolve(item.file) === path.resolve(javaFile));
  if (!record) {
    return false;
  }
  return record.classes.some((cls) => cls.members.some((member) => member.typeName === className));
}

function wordAt(text: string, offset: number): { text: string; range: OffsetRange } | undefined {
  if (offset < 0 || offset > text.length) {
    return undefined;
  }
  let start = offset;
  let end = offset;
  while (start > 0 && /[A-Za-z0-9_]/.test(text[start - 1])) {
    start -= 1;
  }
  while (end < text.length && /[A-Za-z0-9_]/.test(text[end])) {
    end += 1;
  }
  if (start === end) {
    return undefined;
  }
  return { text: text.slice(start, end), range: { start, end } };
}

function dedupe(hits: TargetLocation[]): TargetLocation[] {
  const seen = new Set<string>();
  return hits.filter((hit) => {
    const key = `${hit.file}:${hit.range.start}:${hit.range.end}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}
