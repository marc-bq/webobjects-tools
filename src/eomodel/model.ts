import * as fs from "fs";
import * as path from "path";
import {
  detectFormat,
  isDict,
  parseOpenStep,
  parseXmlPlist,
  patchOpenStep,
  PlistDict,
  PlistFormat,
  PlistValue,
  scalar,
  SourceSpans,
  writePlist,
} from "./plist";

interface PlistFile {
  file: string;
  text: string;
  format: PlistFormat;
  value: PlistDict;
  spans?: SourceSpans;
}

export interface AttributeView {
  name: string;
  fields: Record<string, string>;
  classProperty: boolean;
  locking: boolean;
  primaryKey: boolean;
}

export interface RelationshipView {
  name: string;
  fields: Record<string, string>;
  /** "sourceAttribute=destinationAttribute" pairs, comma separated. */
  joins: string;
  classProperty: boolean;
}

export interface EntityView {
  name: string;
  fields: Record<string, string>;
  attributes: AttributeView[];
  relationships: RelationshipView[];
  /** Keys this editor does not show; they are kept when saving. */
  otherKeys: string[];
}

export interface ModelView {
  name: string;
  dir: string;
  fields: Record<string, string>;
  entities: EntityView[];
  dirty: boolean;
}

export const ENTITY_FIELDS = ["className", "externalName", "parent", "restrictingQualifier", "isAbstractEntity", "cachesObjects", "isReadOnly"];
export const ATTRIBUTE_FIELDS = ["columnName", "prototypeName", "externalType", "valueClassName", "valueType", "width", "precision", "scale", "allowsNull", "definition", "readFormat", "writeFormat"];
export const RELATIONSHIP_FIELDS = ["destination", "isToMany", "isMandatory", "deleteRule", "joinSemantic", "definition", "propagatesPrimaryKey", "ownsDestination"];
const ENTITY_KNOWN = new Set([...ENTITY_FIELDS, "name", "attributes", "relationships", "classProperties", "attributesUsedForLocking", "primaryKeyAttributes"]);

/**
 * An .eomodeld directory: index.eomodeld plus one <Entity>.plist per entity. Edits change the
 * parsed property lists in place; save() writes back only the files that changed, patching the
 * original text so unknown keys and layout survive.
 */
export class EOModel {
  private removed = new Set<string>();
  private renamed: Array<{ from: string; to: string }> = [];
  private dirtyFiles = new Set<string>();

  private constructor(
    readonly dir: string,
    private readonly index: PlistFile,
    private readonly entities: Map<string, PlistFile>,
  ) {}

  static load(dir: string): EOModel {
    const resolved = path.resolve(dir);
    const index = readPlistFile(path.join(resolved, "index.eomodeld"));
    const entities = new Map<string, PlistFile>();
    for (const entry of entityList(index.value)) {
      const name = scalar(entry.name);
      if (!name) {
        continue;
      }
      const file = path.join(resolved, `${name}.plist`);
      entities.set(name, fs.existsSync(file) ? readPlistFile(file) : newPlistFile(file, index.format, { name }));
    }
    return new EOModel(resolved, index, entities);
  }

  get name(): string {
    return path.basename(this.dir).replace(/\.eomodeld$/, "");
  }

  get dirty(): boolean {
    return this.dirtyFiles.size > 0 || this.removed.size > 0 || this.renamed.length > 0;
  }

  entityNames(): string[] {
    return [...this.entities.keys()];
  }

  entity(name: string): PlistDict {
    const file = this.entities.get(name);
    if (!file) {
      throw new Error(`No entity ${name}`);
    }
    return file.value;
  }

  view(): ModelView {
    return {
      name: this.name,
      dir: this.dir,
      fields: pick(this.index.value, ["EOModelVersion", "adaptorName"]),
      entities: this.entityNames().map((name) => this.entityView(name)),
      dirty: this.dirty,
    };
  }

  entityView(name: string): EntityView {
    const entity = this.entity(name);
    const classProperties = names(entity.classProperties);
    const locking = names(entity.attributesUsedForLocking);
    const primaryKeys = names(entity.primaryKeyAttributes);
    return {
      name,
      fields: pick(entity, ENTITY_FIELDS),
      attributes: dicts(entity.attributes).map((attribute) => {
        const attributeName = scalar(attribute.name) ?? "";
        return {
          name: attributeName,
          fields: pick(attribute, ATTRIBUTE_FIELDS),
          classProperty: classProperties.includes(attributeName),
          locking: locking.includes(attributeName),
          primaryKey: primaryKeys.includes(attributeName),
        };
      }),
      relationships: dicts(entity.relationships).map((relationship) => {
        const relationshipName = scalar(relationship.name) ?? "";
        return {
          name: relationshipName,
          fields: pick(relationship, RELATIONSHIP_FIELDS),
          joins: dicts(relationship.joins)
            .map((join) => `${scalar(join.sourceAttribute) ?? ""}=${scalar(join.destinationAttribute) ?? ""}`)
            .join(", "),
          classProperty: classProperties.includes(relationshipName),
        };
      }),
      otherKeys: Object.keys(entity).filter((key) => !ENTITY_KNOWN.has(key)),
    };
  }

  // Entities.

  addEntity(name: string): void {
    this.requireName(name);
    if (this.entities.has(name)) {
      throw new Error(`Entity ${name} already exists`);
    }
    const value: PlistDict = {
      attributes: [],
      attributesUsedForLocking: [],
      className: "EOGenericRecord",
      classProperties: [],
      externalName: name.toUpperCase(),
      name,
      primaryKeyAttributes: [],
      relationships: [],
    };
    const file = path.join(this.dir, `${name}.plist`);
    this.removed.delete(file);
    this.entities.set(name, newPlistFile(file, this.index.format, value));
    this.dirtyFiles.add(file);
    const list = this.indexEntities();
    list.push({ className: "EOGenericRecord", name });
    this.touchIndex();
  }

  removeEntity(name: string): void {
    const file = this.entities.get(name);
    if (!file) {
      return;
    }
    this.entities.delete(name);
    this.removed.add(file.file);
    this.dirtyFiles.delete(file.file);
    const list = this.indexEntities();
    const at = list.findIndex((item) => isDict(item) && scalar(item.name) === name);
    if (at >= 0) {
      list.splice(at, 1);
    }
    this.touchIndex();
  }

  renameEntity(from: string, to: string): void {
    if (from === to) {
      return;
    }
    this.requireName(to);
    if (this.entities.has(to)) {
      throw new Error(`Entity ${to} already exists`);
    }
    const file = this.entities.get(from);
    if (!file) {
      throw new Error(`No entity ${from}`);
    }
    const target = path.join(this.dir, `${to}.plist`);
    this.renamed.push({ from: file.file, to: target });
    this.dirtyFiles.delete(file.file);
    file.file = target;
    file.value.name = to;
    this.dirtyFiles.add(target);
    // Keep the entity order of the index.
    const entries = [...this.entities.entries()].map(([key, item]) => [key === from ? to : key, item] as const);
    this.entities.clear();
    entries.forEach(([key, item]) => this.entities.set(key, item));

    for (const item of this.indexEntities()) {
      if (isDict(item) && scalar(item.name) === from) {
        item.name = to;
        this.touchIndex();
      }
    }
    for (const [name, other] of this.entities) {
      let changed = false;
      for (const relationship of dicts(other.value.relationships)) {
        if (scalar(relationship.destination) === from) {
          relationship.destination = to;
          changed = true;
        }
      }
      if (scalar(other.value.parent) === from) {
        other.value.parent = to;
        changed = true;
      }
      if (changed) {
        this.touch(name);
      }
    }
  }

  setEntityField(name: string, key: string, value: string): void {
    const entity = this.entity(name);
    setOrDelete(entity, key, value);
    if (key === "className") {
      for (const item of this.indexEntities()) {
        if (isDict(item) && scalar(item.name) === name) {
          setOrDelete(item, "className", value);
          this.touchIndex();
        }
      }
    }
    this.touch(name);
  }

  // Attributes.

  addAttribute(entityName: string, name: string, fields: Record<string, string> = {}): void {
    this.requireName(name);
    const entity = this.entity(entityName);
    const attributes = ensureArray(entity, "attributes");
    if (dicts(attributes).some((item) => scalar(item.name) === name)) {
      throw new Error(`Attribute ${name} already exists in ${entityName}`);
    }
    const attribute: PlistDict = { allowsNull: "Y", columnName: name, name };
    Object.entries(fields).forEach(([key, value]) => setOrDelete(attribute, key, value));
    attributes.push(sortKeys(attribute));
    this.touch(entityName);
  }

  updateAttribute(entityName: string, name: string, key: string, value: string): void {
    const attribute = this.findItem(entityName, "attributes", name);
    setOrDelete(attribute, key, value);
    this.touch(entityName);
  }

  setAttributeFlag(entityName: string, name: string, flag: "classProperty" | "locking" | "primaryKey", on: boolean): void {
    const entity = this.entity(entityName);
    const key = flag === "classProperty" ? "classProperties" : flag === "locking" ? "attributesUsedForLocking" : "primaryKeyAttributes";
    toggleName(entity, key, name, on);
    this.touch(entityName);
  }

  renameAttribute(entityName: string, from: string, to: string): void {
    if (from === to) {
      return;
    }
    this.requireName(to);
    const entity = this.entity(entityName);
    if (dicts(entity.attributes).some((item) => scalar(item.name) === to)) {
      throw new Error(`Attribute ${to} already exists in ${entityName}`);
    }
    const attribute = this.findItem(entityName, "attributes", from);
    attribute.name = to;
    for (const key of ["classProperties", "attributesUsedForLocking", "primaryKeyAttributes"]) {
      renameInList(entity, key, from, to);
    }
    for (const relationship of dicts(entity.relationships)) {
      for (const join of dicts(relationship.joins)) {
        if (scalar(join.sourceAttribute) === from) {
          join.sourceAttribute = to;
        }
      }
    }
    this.touch(entityName);
    for (const [name, other] of this.entities) {
      let changed = false;
      for (const relationship of dicts(other.value.relationships)) {
        if (scalar(relationship.destination) !== entityName) {
          continue;
        }
        for (const join of dicts(relationship.joins)) {
          if (scalar(join.destinationAttribute) === from) {
            join.destinationAttribute = to;
            changed = true;
          }
        }
      }
      if (changed) {
        this.touch(name);
      }
    }
  }

  removeAttribute(entityName: string, name: string): void {
    const entity = this.entity(entityName);
    removeItem(entity, "attributes", name);
    for (const key of ["classProperties", "attributesUsedForLocking", "primaryKeyAttributes"]) {
      toggleName(entity, key, name, false);
    }
    this.touch(entityName);
  }

  // Relationships.

  addRelationship(entityName: string, name: string, destination: string, toMany: boolean, joins = ""): void {
    this.requireName(name);
    const entity = this.entity(entityName);
    const relationships = ensureArray(entity, "relationships");
    if (dicts(relationships).some((item) => scalar(item.name) === name)) {
      throw new Error(`Relationship ${name} already exists in ${entityName}`);
    }
    const relationship: PlistDict = {
      destination,
      isToMany: toMany ? "Y" : "N",
      joinSemantic: "EOInnerJoin",
      joins: parseJoins(joins),
      name,
    };
    relationships.push(relationship);
    toggleName(entity, "classProperties", name, true);
    this.touch(entityName);
  }

  updateRelationship(entityName: string, name: string, key: string, value: string): void {
    const relationship = this.findItem(entityName, "relationships", name);
    if (key === "joins") {
      relationship.joins = parseJoins(value);
    } else {
      setOrDelete(relationship, key, value);
    }
    this.touch(entityName);
  }

  setRelationshipClassProperty(entityName: string, name: string, on: boolean): void {
    toggleName(this.entity(entityName), "classProperties", name, on);
    this.touch(entityName);
  }

  renameRelationship(entityName: string, from: string, to: string): void {
    if (from === to) {
      return;
    }
    this.requireName(to);
    const entity = this.entity(entityName);
    if (dicts(entity.relationships).some((item) => scalar(item.name) === to)) {
      throw new Error(`Relationship ${to} already exists in ${entityName}`);
    }
    this.findItem(entityName, "relationships", from).name = to;
    renameInList(entity, "classProperties", from, to);
    this.touch(entityName);
  }

  removeRelationship(entityName: string, name: string): void {
    const entity = this.entity(entityName);
    removeItem(entity, "relationships", name);
    toggleName(entity, "classProperties", name, false);
    this.touch(entityName);
  }

  /** Writes the changed files. Returns the paths written, renamed, or deleted. */
  save(): string[] {
    const written: string[] = [];
    for (const rename of this.renamed) {
      if (fs.existsSync(rename.from)) {
        fs.renameSync(rename.from, rename.to);
        written.push(rename.to);
      }
      const fspecFrom = rename.from.replace(/\.plist$/, ".fspec");
      if (fs.existsSync(fspecFrom)) {
        fs.renameSync(fspecFrom, rename.to.replace(/\.plist$/, ".fspec"));
      }
    }
    for (const file of this.removed) {
      if (fs.existsSync(file)) {
        fs.unlinkSync(file);
        written.push(file);
      }
      const fspec = file.replace(/\.plist$/, ".fspec");
      if (fs.existsSync(fspec)) {
        fs.unlinkSync(fspec);
      }
    }
    const files = [this.index, ...this.entities.values()].filter((file) => this.dirtyFiles.has(file.file));
    for (const file of files) {
      const output = serialize(file);
      if (output !== file.text || !fs.existsSync(file.file)) {
        fs.writeFileSync(file.file, output, "utf8");
        written.push(file.file);
      }
      // Later edits patch the text just written.
      Object.assign(file, readPlistFile(file.file));
    }
    this.removed.clear();
    this.renamed = [];
    this.dirtyFiles.clear();
    return written;
  }

  /** The file contents save() would write, by path, without writing them. */
  pendingOutput(): Map<string, string> {
    const out = new Map<string, string>();
    for (const file of [this.index, ...this.entities.values()]) {
      if (this.dirtyFiles.has(file.file)) {
        out.set(file.file, serialize(file));
      }
    }
    return out;
  }

  private indexEntities(): PlistValue[] {
    return ensureArray(this.index.value, "entities");
  }

  private touchIndex(): void {
    this.dirtyFiles.add(this.index.file);
  }

  private touch(entityName: string): void {
    const file = this.entities.get(entityName);
    if (file) {
      this.dirtyFiles.add(file.file);
    }
  }

  private findItem(entityName: string, key: "attributes" | "relationships", name: string): PlistDict {
    const item = dicts(this.entity(entityName)[key]).find((entry) => scalar(entry.name) === name);
    if (!item) {
      throw new Error(`No ${key === "attributes" ? "attribute" : "relationship"} ${name} in ${entityName}`);
    }
    return item;
  }

  private requireName(name: string): void {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
      throw new Error(`'${name}' is not a valid name`);
    }
  }
}

function readPlistFile(file: string): PlistFile {
  const text = fs.readFileSync(file, "utf8");
  const format = detectFormat(text);
  if (format === "xml") {
    const value = parseXmlPlist(text);
    return { file, text, format, value: isDict(value) ? value : {} };
  }
  const spans: SourceSpans = new WeakMap();
  const value = parseOpenStep(text, spans);
  return { file, text, format, value: isDict(value) ? value : {}, spans };
}

function newPlistFile(file: string, format: PlistFormat, value: PlistDict): PlistFile {
  return { file, text: "", format, value };
}

function serialize(file: PlistFile): string {
  if (file.format === "openstep" && file.spans && file.text) {
    return patchOpenStep(file.text, file.spans, file.value);
  }
  return writePlist(file.value, file.format);
}

function entityList(index: PlistDict): PlistDict[] {
  return dicts(index.entities);
}

function dicts(value: PlistValue | undefined): PlistDict[] {
  return Array.isArray(value) ? value.filter(isDict) : [];
}

function names(value: PlistValue | undefined): string[] {
  return Array.isArray(value) ? value.map((item) => scalar(item)).filter((item): item is string => item !== undefined) : [];
}

function pick(dict: PlistDict, keys: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of keys) {
    const value = scalar(dict[key]);
    if (value !== undefined) {
      out[key] = value;
    }
  }
  return out;
}

function ensureArray(dict: PlistDict, key: string): PlistValue[] {
  const value = dict[key];
  if (Array.isArray(value)) {
    return value;
  }
  const created: PlistValue[] = [];
  dict[key] = created;
  return created;
}

function setOrDelete(dict: PlistDict, key: string, value: string): void {
  if (value === "") {
    delete dict[key];
  } else {
    dict[key] = value;
  }
}

function toggleName(dict: PlistDict, key: string, name: string, on: boolean): void {
  const list = ensureArray(dict, key);
  const at = list.findIndex((item) => scalar(item) === name);
  if (on && at < 0) {
    list.push(name);
    list.sort((a, b) => (scalar(a) ?? "").localeCompare(scalar(b) ?? ""));
  } else if (!on && at >= 0) {
    list.splice(at, 1);
  }
}

function renameInList(dict: PlistDict, key: string, from: string, to: string): void {
  const list = dict[key];
  if (!Array.isArray(list)) {
    return;
  }
  const at = list.findIndex((item) => scalar(item) === from);
  if (at >= 0) {
    list[at] = to;
    list.sort((a, b) => (scalar(a) ?? "").localeCompare(scalar(b) ?? ""));
  }
}

function removeItem(entity: PlistDict, key: "attributes" | "relationships", name: string): void {
  const list = entity[key];
  if (!Array.isArray(list)) {
    return;
  }
  const at = list.findIndex((item) => isDict(item) && scalar(item.name) === name);
  if (at >= 0) {
    list.splice(at, 1);
  }
}

function parseJoins(text: string): PlistDict[] {
  return text
    .split(",")
    .map((pair) => pair.trim())
    .filter(Boolean)
    .map((pair) => {
      const [source, destination] = pair.split("=").map((part) => part.trim());
      return { destinationAttribute: destination ?? "", sourceAttribute: source ?? "" };
    });
}

function sortKeys(dict: PlistDict): PlistDict {
  const out: PlistDict = {};
  Object.keys(dict)
    .sort((a, b) => a.localeCompare(b))
    .forEach((key) => (out[key] = dict[key]));
  return out;
}
