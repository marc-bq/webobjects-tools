import * as fs from "fs";
import * as path from "path";
import { componentForFile, findClass, javaForComponent, WorkspaceIndex } from "../navigation/componentIndex";

export interface NewComponentOptions {
  name: string;
  /** Folder that receives the Name.wo bundle (or the inline Name.html). */
  componentsDir: string;
  /** Folder of the Java file, already including the package folders. */
  javaDir: string;
  packageName: string;
  superclass: string;
  /** Import for the superclass, when it is not in the same package. */
  superclassImport?: string;
  /** "wod" writes Name.html and Name.wod; "inline" writes only Name.html with Wonder inline tags. */
  template: "wod" | "inline";
  /** Also write Name.api, for reusable components. */
  api: boolean;
}

export interface PlannedFile {
  file: string;
  content: string;
}

export const KNOWN_SUPERCLASSES: Record<string, string> = {
  WOComponent: "com.webobjects.appserver.WOComponent",
  ERXComponent: "er.extensions.components.ERXComponent",
  ERXNonSynchronizingComponent: "er.extensions.components.ERXNonSynchronizingComponent",
  ERXStatelessComponent: "er.extensions.components.ERXStatelessComponent",
};

export function validComponentName(name: string): string | undefined {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
    return "Use letters, digits, and underscores, starting with a letter.";
  }
  return undefined;
}

/** The files a new component consists of. */
export function planComponent(options: NewComponentOptions): PlannedFile[] {
  const { name } = options;
  const bundle = path.join(options.componentsDir, `${name}.wo`);
  const files: PlannedFile[] = [];
  if (options.template === "wod") {
    files.push({ file: path.join(bundle, `${name}.html`), content: "<webobject name=\"Content\"></webobject>\n" });
    files.push({ file: path.join(bundle, `${name}.wod`), content: "Content : WOComponentContent {\n}\n" });
  } else {
    files.push({ file: path.join(bundle, `${name}.html`), content: "<wo:WOComponentContent />\n" });
  }
  files.push({
    file: path.join(bundle, `${name}.woo`),
    content: '{\n    "WebObjects Release" = "WebObjects 5.4.3";\n    encoding = "UTF-8";\n}\n',
  });
  if (options.api) {
    files.push({
      file: path.join(options.componentsDir, `${name}.api`),
      content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<wodefinitions>\n\t<wo class="${name}" wocomponentcontent="true">\n\t</wo>\n</wodefinitions>\n`,
    });
  }
  const imports = ["com.webobjects.appserver.WOContext"];
  const superImport = options.superclassImport ?? KNOWN_SUPERCLASSES[options.superclass];
  if (superImport && packageOf(superImport) !== options.packageName) {
    imports.push(superImport);
  }
  const java = [
    options.packageName ? `package ${options.packageName};\n` : "",
    ...imports.sort().map((item) => `import ${item};`),
    "",
    `public class ${name} extends ${options.superclass} {`,
    `    public ${name}(WOContext context) {`,
    "        super(context);",
    "    }",
    "}",
    "",
  ]
    .filter((line, index) => index !== 0 || line !== "")
    .join("\n");
  files.push({ file: path.join(options.javaDir, `${name}.java`), content: java });
  return files;
}

/** Files of the plan that already exist; creating the component must not overwrite them. */
export function conflicts(files: PlannedFile[]): string[] {
  const existing = files.map((item) => item.file).filter((file) => fs.existsSync(file));
  const bundle = files.find((item) => item.file.includes(".wo" + path.sep));
  if (bundle) {
    const dir = path.dirname(bundle.file);
    if (fs.existsSync(dir) && !existing.includes(dir)) {
      existing.unshift(dir);
    }
  }
  return existing;
}

export function writePlan(files: PlannedFile[]): void {
  for (const item of files) {
    fs.mkdirSync(path.dirname(item.file), { recursive: true });
    fs.writeFileSync(item.file, item.content, { encoding: "utf8", flag: "wx" });
  }
}

export interface JavaLocation {
  javaDir: string;
  packageName: string;
}

/**
 * Where the Java class of a new component in `componentsDir` goes: next to the class of a sibling
 * component when there is one, else in the Maven or WOLips source folder of the project.
 */
export function suggestJavaLocation(index: WorkspaceIndex, componentsDir: string): JavaLocation | undefined {
  const siblings = index.components.filter((item) => path.dirname(item.dir) === path.resolve(componentsDir) || item.dir === path.resolve(componentsDir));
  const counts = new Map<string, { location: JavaLocation; count: number }>();
  for (const component of siblings) {
    const java = javaForComponent(index, component);
    if (java) {
      const location = { javaDir: path.dirname(java.file), packageName: java.model.packageName };
      const key = `${location.javaDir}|${location.packageName}`;
      counts.set(key, { location, count: (counts.get(key)?.count ?? 0) + 1 });
    }
  }
  const best = [...counts.values()].sort((a, b) => b.count - a.count || b.location.packageName.length - a.location.packageName.length)[0];
  if (best) {
    return best.location;
  }
  const project = projectRoot(componentsDir);
  if (!project) {
    return undefined;
  }
  for (const candidate of [path.join("src", "main", "java"), "Sources"]) {
    const dir = path.join(project, candidate);
    if (fs.existsSync(dir)) {
      return { javaDir: dir, packageName: "" };
    }
  }
  return undefined;
}

/** The nearest folder at or above `dir` with a pom.xml, build.xml, or .project file. */
export function projectRoot(dir: string): string | undefined {
  let current = path.resolve(dir);
  for (;;) {
    if (["pom.xml", "build.xml", ".project"].some((file) => fs.existsSync(path.join(current, file)))) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      return undefined;
    }
    current = parent;
  }
}

/** The superclass most components of the workspace extend, to offer it first. */
export function commonSuperclass(index: WorkspaceIndex): string {
  const counts = new Map<string, number>();
  for (const component of index.components) {
    const java = javaForComponent(index, component);
    const superName = java?.model.superName?.split(".").pop();
    if (superName) {
      counts.set(superName, (counts.get(superName) ?? 0) + 1);
    }
  }
  const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  return best?.[0] ?? "ERXComponent";
}

/** The import for a superclass: a known framework class, or a workspace class in another package. */
export function superclassImport(index: WorkspaceIndex, superclass: string, near: string): string | undefined {
  if (superclass.includes(".")) {
    return superclass;
  }
  if (KNOWN_SUPERCLASSES[superclass]) {
    return KNOWN_SUPERCLASSES[superclass];
  }
  const found = findClass(index, superclass, near);
  if (found?.model.packageName) {
    return `${found.model.packageName}.${found.model.name}`;
  }
  return undefined;
}

/** The folder that holds component bundles, from any file or folder of a component. */
export function componentsDirFor(index: WorkspaceIndex, resource: string): string {
  const component = componentForFile(index, resource);
  if (component) {
    return path.basename(component.dir).endsWith(".wo") ? path.dirname(component.dir) : component.dir;
  }
  const parts = path.resolve(resource).split(path.sep);
  const wo = parts.findIndex((part) => part.endsWith(".wo"));
  if (wo > 0) {
    return parts.slice(0, wo).join(path.sep);
  }
  return fs.existsSync(resource) && fs.statSync(resource).isDirectory() ? resource : path.dirname(resource);
}

function packageOf(qualified: string): string {
  return qualified.includes(".") ? qualified.slice(0, qualified.lastIndexOf(".")) : "";
}
