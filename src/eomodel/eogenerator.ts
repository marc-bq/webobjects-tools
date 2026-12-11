import * as fs from "fs";
import * as path from "path";
import { AttributeView, EntityView, EOModel, RelationshipView } from "./model";

export interface EOGenOptions {
  /** Folder of the generated _Entity.java files (the source root when packageDirs is set). */
  destination: string;
  /** Folder of the Entity.java subclasses, written only when missing. */
  subclassDestination: string;
  /** Put files in package folders under the destinations. */
  packageDirs: boolean;
  /** Superclass of generated classes whose entity has no parent. */
  superclass: string;
  /** "wonder" adds ERXKey constants; "plain" uses only String keys. */
  style: "wonder" | "plain";
  /** Other models (.eomodeld folders) that hold prototypes or destination entities. */
  refModels: string[];
}

export interface GeneratedFile {
  file: string;
  content: string;
  /** False for subclasses that already exist and are left alone. */
  write: boolean;
}

export interface Prototype {
  valueClassName?: string;
  valueType?: string;
}

/** Common prototypes of ERPrototypes, used when no prototype entity is found. */
const BUILTIN_PROTOTYPES: Record<string, Prototype> = {
  id: { valueClassName: "NSNumber", valueType: "i" },
  longId: { valueClassName: "NSNumber", valueType: "l" },
  intNumber: { valueClassName: "NSNumber", valueType: "i" },
  longNumber: { valueClassName: "NSNumber", valueType: "l" },
  doubleNumber: { valueClassName: "NSNumber", valueType: "d" },
  floatNumber: { valueClassName: "NSNumber", valueType: "f" },
  boolean: { valueClassName: "NSNumber", valueType: "c" },
  flag: { valueClassName: "NSNumber", valueType: "c" },
  amount: { valueClassName: "NSDecimalNumber", valueType: "B" },
  money: { valueClassName: "NSDecimalNumber", valueType: "B" },
  date: { valueClassName: "NSTimestamp" },
  dateTime: { valueClassName: "NSTimestamp" },
  localDate: { valueClassName: "java.time.LocalDate" },
  localDateTime: { valueClassName: "java.time.LocalDateTime" },
  blob: { valueClassName: "NSData" },
  mutableDictionary: { valueClassName: "er.extensions.foundation.ERXMutableDictionary" },
};

const SIMPLE_TYPES: Record<string, string> = {
  NSString: "String",
  String: "String",
  "java.lang.String": "String",
  NSDecimalNumber: "java.math.BigDecimal",
  BigDecimal: "java.math.BigDecimal",
  "java.math.BigDecimal": "java.math.BigDecimal",
  NSCalendarDate: "NSTimestamp",
  NSTimestamp: "NSTimestamp",
  "com.webobjects.foundation.NSTimestamp": "NSTimestamp",
  NSData: "NSData",
  "com.webobjects.foundation.NSData": "NSData",
  Boolean: "Boolean",
  "java.lang.Boolean": "Boolean",
  Integer: "Integer",
  Long: "Long",
  Double: "Double",
};

const NUMBER_TYPES: Record<string, string> = {
  i: "Integer",
  l: "Long",
  s: "Short",
  d: "Double",
  f: "Float",
  c: "Boolean",
  B: "java.math.BigDecimal",
  b: "Byte",
};

/** Reads an .eogen file: the WOLips EOGenerator command-line flags. */
export function parseEOGen(text: string): Record<string, string[] | true> {
  const flags: Record<string, string[] | true> = {};
  const tokens = text.match(/"[^"]*"|\S+/g) ?? [];
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (!token.startsWith("-")) {
      continue;
    }
    const name = token.slice(1);
    const next = tokens[i + 1];
    if (next !== undefined && !next.startsWith("-")) {
      const value = next.replace(/^"|"$/g, "");
      const existing = flags[name];
      flags[name] = Array.isArray(existing) ? [...existing, value] : [value];
      i += 1;
    } else {
      flags[name] = true;
    }
  }
  return flags;
}

/**
 * Options for a model: its .eogen file when there is one (paths relative to the project folder),
 * else the Maven or WOLips source folder of the project.
 */
export function optionsForModel(modelDir: string, defaults: { superclass: string; style: "wonder" | "plain" }): EOGenOptions {
  const project = projectFolder(modelDir);
  const name = path.basename(modelDir).replace(/\.eomodeld$/, "");
  const eogen = [path.join(path.dirname(modelDir), `${name}.eogen`), path.join(project, `${name}.eogen`)].find((file) => fs.existsSync(file));
  const sourceRoot = [path.join(project, "src", "main", "java"), path.join(project, "Sources")].find((dir) => fs.existsSync(dir)) ?? path.join(project, "Sources");
  const options: EOGenOptions = {
    destination: sourceRoot,
    subclassDestination: sourceRoot,
    packageDirs: true,
    superclass: defaults.superclass,
    style: defaults.style,
    refModels: [],
  };
  if (eogen) {
    const flags = parseEOGen(fs.readFileSync(eogen, "utf8"));
    const first = (key: string): string | undefined => (Array.isArray(flags[key]) ? (flags[key] as string[])[0] : undefined);
    const destination = first("destination");
    const subclass = first("subclassDestination");
    if (destination) {
      options.destination = path.resolve(project, destination);
    }
    options.subclassDestination = subclass ? path.resolve(project, subclass) : options.destination;
    options.packageDirs = flags.packagedirs === true || flags.packageDirs === true;
    const refs = flags.refmodel;
    if (Array.isArray(refs)) {
      options.refModels = refs.map((item) => path.resolve(project, item));
    }
  }
  return options;
}

function projectFolder(modelDir: string): string {
  let current = path.dirname(path.resolve(modelDir));
  for (;;) {
    if (["pom.xml", "build.xml", ".project"].some((file) => fs.existsSync(path.join(current, file)))) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      return path.basename(path.dirname(modelDir)) === "Resources" ? path.dirname(path.dirname(modelDir)) : path.dirname(modelDir);
    }
    current = parent;
  }
}

/** Prototype attributes of the prototype entities (EO*Prototypes) in the given models. */
export function loadPrototypes(models: EOModel[]): Map<string, Prototype> {
  const prototypes = new Map<string, Prototype>();
  const entities: EntityView[] = [];
  for (const model of models) {
    for (const name of model.entityNames()) {
      if (/^EO\w*Prototypes$/.test(name)) {
        entities.push(model.entityView(name));
      }
    }
  }
  // EOPrototypes is the generic set; adaptor-specific sets such as EOJDBCPrototypes win.
  entities.sort((a, b) => (a.name === "EOPrototypes" ? 0 : 1) - (b.name === "EOPrototypes" ? 0 : 1));
  for (const entity of entities) {
    for (const attribute of entity.attributes) {
      prototypes.set(attribute.name, { valueClassName: attribute.fields.valueClassName, valueType: attribute.fields.valueType });
    }
  }
  return prototypes;
}

export function javaType(attribute: AttributeView, prototypes: Map<string, Prototype>): string {
  const protoName = attribute.fields.prototypeName;
  const proto = protoName
    ? prototypes.get(protoName) ?? BUILTIN_PROTOTYPES[protoName] ?? (/^(var)?char\d*$|^(long|medium)?text$|^string\d*$|^varcharLarge$/i.test(protoName) ? { valueClassName: "NSString" } : undefined)
    : undefined;
  const valueClassName = attribute.fields.valueClassName ?? proto?.valueClassName;
  const valueType = attribute.fields.valueType ?? proto?.valueType;
  if (!valueClassName) {
    return "Object";
  }
  if (valueClassName === "NSNumber" || valueClassName === "java.lang.Number" || valueClassName === "Number") {
    return NUMBER_TYPES[valueType ?? "i"] ?? "Integer";
  }
  return SIMPLE_TYPES[valueClassName] ?? valueClassName;
}

/** Constant name for a key: firstName becomes FIRST_NAME. */
export function constantName(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1_$2")
    .toUpperCase();
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function splitClass(qualified: string): { packageName: string; simple: string } {
  const at = qualified.lastIndexOf(".");
  return at < 0 ? { packageName: "", simple: qualified } : { packageName: qualified.slice(0, at), simple: qualified.slice(at + 1) };
}

/** Generated files for every entity of the model with its own Java class. */
export function generateModel(model: EOModel, options: EOGenOptions, others: EOModel[] = []): GeneratedFile[] {
  const all = [model, ...others];
  const prototypes = loadPrototypes(all);
  const classOf = new Map<string, string>();
  for (const item of all) {
    for (const name of item.entityNames()) {
      const className = item.entityView(name).fields.className;
      if (className && !classOf.has(name)) {
        classOf.set(name, className);
      }
    }
  }
  const files: GeneratedFile[] = [];
  for (const name of model.entityNames()) {
    const entity = model.entityView(name);
    const className = entity.fields.className;
    if (!className || className === "EOGenericRecord" || /^EO\w*Prototypes$/.test(name)) {
      continue;
    }
    files.push(...generateEntity(entity, options, prototypes, classOf));
  }
  return files;
}

export function generateEntity(
  entity: EntityView,
  options: EOGenOptions,
  prototypes: Map<string, Prototype>,
  classOf: Map<string, string>,
): GeneratedFile[] {
  const { packageName, simple } = splitClass(entity.fields.className);
  const base = `_${simple}`;
  const folder = (root: string): string => (options.packageDirs && packageName ? path.join(root, ...packageName.split(".")) : root);
  const parentClass = entity.fields.parent ? classOf.get(entity.fields.parent) : undefined;
  const superclass = parentClass ?? options.superclass;
  const wonder = options.style === "wonder";

  const attributes = entity.attributes.filter((item) => item.classProperty);
  const relationships = entity.relationships.filter((item) => item.classProperty);
  const typeOf = (relationship: RelationshipView): string => classOf.get(relationship.fields.destination) ?? "EOEnterpriseObject";
  const toOne = relationships.filter((item) => item.fields.isToMany !== "Y");
  const toMany = relationships.filter((item) => item.fields.isToMany === "Y");

  const lines: string[] = [];
  const out = (...items: string[]): void => {
    lines.push(...items);
  };
  out(`// Generated from the ${entity.name} entity. Do not edit: changes go in ${simple}.java.`);
  if (packageName) {
    out(`package ${packageName};`, "");
  }
  out(
    "import com.webobjects.eoaccess.*;",
    "import com.webobjects.eocontrol.*;",
    "import com.webobjects.foundation.*;",
  );
  if (wonder) {
    out("import er.extensions.eof.*;");
  }
  out("", '@SuppressWarnings("all")', `public abstract class ${base} extends ${superclass} {`);
  out(`  public static final String ENTITY_NAME = "${entity.name}";`, "");

  if (wonder) {
    out("  // Attribute keys");
    for (const attribute of attributes) {
      const type = javaType(attribute, prototypes);
      out(`  public static final ERXKey<${type}> ${constantName(attribute.name)} = new ERXKey<${type}>("${attribute.name}");`);
    }
    out("  // Relationship keys");
    for (const relationship of relationships) {
      const type = typeOf(relationship);
      out(`  public static final ERXKey<${type}> ${constantName(relationship.name)} = new ERXKey<${type}>("${relationship.name}");`);
    }
    out("");
  }
  out("  // Attributes");
  for (const attribute of attributes) {
    out(`  public static final String ${constantName(attribute.name)}_KEY = "${attribute.name}";`);
  }
  out("  // Relationships");
  for (const relationship of relationships) {
    out(`  public static final String ${constantName(relationship.name)}_KEY = "${relationship.name}";`);
  }
  out("");

  out(
    `  public ${simple} localInstanceIn(EOEditingContext editingContext) {`,
    `    ${simple} localInstance = (${simple}) EOUtilities.localInstanceOfObject(editingContext, this);`,
    "    if (localInstance == null) {",
    `      throw new IllegalStateException("${simple} " + this + " is not saved yet, so it has no local instance.");`,
    "    }",
    "    return localInstance;",
    "  }",
    "",
  );

  for (const attribute of attributes) {
    const type = javaType(attribute, prototypes);
    const key = `${constantName(attribute.name)}_KEY`;
    out(
      `  public ${type} ${attribute.name}() {`,
      `    return (${type}) storedValueForKey(${base}.${key});`,
      "  }",
      "",
      `  public void set${capitalize(attribute.name)}(${type} value) {`,
      `    takeStoredValueForKey(value, ${base}.${key});`,
      "  }",
      "",
    );
  }

  for (const relationship of toOne) {
    const type = typeOf(relationship);
    const key = `${constantName(relationship.name)}_KEY`;
    const cap = capitalize(relationship.name);
    out(
      `  public ${type} ${relationship.name}() {`,
      `    return (${type}) storedValueForKey(${base}.${key});`,
      "  }",
      "",
      `  public void set${cap}(${type} value) {`,
      `    takeStoredValueForKey(value, ${base}.${key});`,
      "  }",
      "",
      `  /** Sets ${relationship.name} and updates the inverse relationship. */`,
      `  public void set${cap}Relationship(${type} value) {`,
      "    if (value == null) {",
      `      ${type} oldValue = ${relationship.name}();`,
      "      if (oldValue != null) {",
      `        removeObjectFromBothSidesOfRelationshipWithKey(oldValue, ${base}.${key});`,
      "      }",
      "    } else {",
      `      addObjectToBothSidesOfRelationshipWithKey(value, ${base}.${key});`,
      "    }",
      "  }",
      "",
    );
  }

  for (const relationship of toMany) {
    const type = typeOf(relationship);
    const key = `${constantName(relationship.name)}_KEY`;
    const cap = capitalize(relationship.name);
    out(
      `  public NSArray<${type}> ${relationship.name}() {`,
      `    return (NSArray<${type}>) storedValueForKey(${base}.${key});`,
      "  }",
      "",
      `  public NSArray<${type}> ${relationship.name}(EOQualifier qualifier) {`,
      `    NSArray<${type}> results = ${relationship.name}();`,
      `    return qualifier == null ? results : (NSArray<${type}>) EOQualifier.filteredArrayWithQualifier(results, qualifier);`,
      "  }",
      "",
      `  public void addTo${cap}(${type} object) {`,
      `    includeObjectIntoPropertyWithKey(object, ${base}.${key});`,
      "  }",
      "",
      `  public void removeFrom${cap}(${type} object) {`,
      `    excludeObjectFromPropertyWithKey(object, ${base}.${key});`,
      "  }",
      "",
      `  /** Adds to ${relationship.name} and updates the inverse relationship. */`,
      `  public void addTo${cap}Relationship(${type} object) {`,
      `    addObjectToBothSidesOfRelationshipWithKey(object, ${base}.${key});`,
      "  }",
      "",
      `  /** Removes from ${relationship.name} and updates the inverse relationship. */`,
      `  public void removeFrom${cap}Relationship(${type} object) {`,
      `    removeObjectFromBothSidesOfRelationshipWithKey(object, ${base}.${key});`,
      "  }",
      "",
    );
  }

  // Mandatory class properties become parameters of create(), primary keys excepted.
  const required = attributes.filter((item) => item.fields.allowsNull === "N" && !item.primaryKey);
  const requiredToOne = toOne.filter((item) => item.fields.isMandatory === "Y");
  const params = [
    "EOEditingContext editingContext",
    ...required.map((item) => `${javaType(item, prototypes)} ${item.name}`),
    ...requiredToOne.map((item) => `${typeOf(item)} ${item.name}`),
  ];
  out(
    `  public static ${simple} create${simple}(${params.join(", ")}) {`,
    `    ${simple} eo = (${simple}) EOUtilities.createAndInsertInstance(editingContext, ${base}.ENTITY_NAME);`,
    ...required.map((item) => `    eo.set${capitalize(item.name)}(${item.name});`),
    ...requiredToOne.map((item) => `    eo.set${capitalize(item.name)}Relationship(${item.name});`),
    "    return eo;",
    "  }",
    "",
    `  public static NSArray<${simple}> fetchAll${simple}s(EOEditingContext editingContext) {`,
    `    return ${base}.fetch${simple}s(editingContext, null, null);`,
    "  }",
    "",
    `  public static NSArray<${simple}> fetch${simple}s(EOEditingContext editingContext, EOQualifier qualifier, NSArray<EOSortOrdering> sortOrderings) {`,
    `    EOFetchSpecification fetchSpec = new EOFetchSpecification(${base}.ENTITY_NAME, qualifier, sortOrderings);`,
    `    return (NSArray<${simple}>) editingContext.objectsWithFetchSpecification(fetchSpec);`,
    "  }",
    "",
    `  public static ${simple} fetch${simple}(EOEditingContext editingContext, EOQualifier qualifier) {`,
    `    NSArray<${simple}> eoObjects = ${base}.fetch${simple}s(editingContext, qualifier, null);`,
    "    if (eoObjects.count() > 1) {",
    `      throw new IllegalStateException("More than one ${simple} matched the qualifier '" + qualifier + "'.");`,
    "    }",
    "    return eoObjects.count() == 0 ? null : eoObjects.objectAtIndex(0);",
    "  }",
    "",
    `  public static ${simple} fetchRequired${simple}(EOEditingContext editingContext, EOQualifier qualifier) {`,
    `    ${simple} eoObject = ${base}.fetch${simple}(editingContext, qualifier);`,
    "    if (eoObject == null) {",
    `      throw new NoSuchElementException("No ${simple} matched the qualifier '" + qualifier + "'.");`,
    "    }",
    "    return eoObject;",
    "  }",
    "}",
    "",
  );
  const baseContent = lines.join("\n").replace("import com.webobjects.foundation.*;", "import com.webobjects.foundation.*;\nimport java.util.NoSuchElementException;");

  const subFile = path.join(folder(options.subclassDestination), `${simple}.java`);
  const subContent = [
    packageName ? `package ${packageName};\n` : "",
    `public class ${simple} extends ${base} {`,
    "}",
    "",
  ]
    .filter((line, index) => index !== 0 || line !== "")
    .join("\n");
  return [
    { file: path.join(folder(options.destination), `${base}.java`), content: baseContent, write: true },
    { file: subFile, content: subContent, write: !fs.existsSync(subFile) },
  ];
}

/** Writes the generated files that need writing, and returns them. Base classes are only rewritten when they change. */
export function writeGenerated(files: GeneratedFile[]): GeneratedFile[] {
  const written: GeneratedFile[] = [];
  for (const item of files) {
    if (!item.write) {
      continue;
    }
    if (fs.existsSync(item.file) && fs.readFileSync(item.file, "utf8") === item.content) {
      continue;
    }
    fs.mkdirSync(path.dirname(item.file), { recursive: true });
    fs.writeFileSync(item.file, item.content, "utf8");
    written.push(item);
  }
  return written;
}
