import * as fs from "fs";
import * as path from "path";

export interface BuildProject {
  dir: string;
  name: string;
  tool: "maven" | "ant";
  /** Maven packaging (woapplication, woframework, jar, pom...) when known. */
  packaging?: string;
  /** The command that runs the tool: ./mvnw when the project has a wrapper. */
  command: string;
}

export interface BuildGoal {
  label: string;
  args: string[];
}

export interface DeployScript {
  name: string;
  /** Command line to run. */
  command: string;
  cwd: string;
}

export interface ConfiguredScript {
  name?: string;
  command: string;
  cwd?: string;
}

const SKIP = new Set(["node_modules", ".git", "target", "build", "dist", "out", ".vscode-test", "Sources", "Components", "Resources", "WebServerResources", "src"]);
const SCRIPT_DIRS = ["", "scripts", "script", "bin", "deploy", "deployment", "tools"];
const DEPLOY_SCRIPT = /^deploy[\w.-]*?(\.(sh|command|bash|zsh|bat|cmd|ps1|py|rb))?$/i;

export const MAVEN_GOALS: BuildGoal[] = [
  { label: "package", args: ["package"] },
  { label: "clean package", args: ["clean", "package"] },
  { label: "install", args: ["install"] },
  { label: "clean install", args: ["clean", "install"] },
  { label: "clean", args: ["clean"] },
];

export const ANT_GOALS: BuildGoal[] = [
  { label: "build", args: [] },
  { label: "clean", args: ["clean"] },
];

/** Maven and Ant projects in the workspace, WebObjects applications first. */
export function findBuildProjects(roots: string[], maxDepth = 3): BuildProject[] {
  const projects: BuildProject[] = [];
  const visit = (dir: string, depth: number): void => {
    const pom = path.join(dir, "pom.xml");
    const ant = path.join(dir, "build.xml");
    if (fs.existsSync(pom)) {
      const text = safeRead(pom);
      const packaging = /<packaging>\s*([\w.-]+)\s*<\/packaging>/.exec(text)?.[1] ?? "jar";
      const artifact = /<artifactId>\s*([\w.-]+)\s*<\/artifactId>/.exec(text.replace(/<parent>[\s\S]*?<\/parent>/, ""))?.[1];
      const wrapper = process.platform === "win32" ? "mvnw.cmd" : "mvnw";
      projects.push({
        dir,
        name: artifact ?? path.basename(dir),
        tool: "maven",
        packaging,
        command: fs.existsSync(path.join(dir, wrapper)) ? (process.platform === "win32" ? ".\\mvnw.cmd" : "./mvnw") : "mvn",
      });
    } else if (fs.existsSync(ant)) {
      const name = /<project[^>]*\bname=["']([^"']+)["']/.exec(safeRead(ant))?.[1] ?? path.basename(dir);
      projects.push({ dir, name, tool: "ant", command: "ant" });
    }
    if (depth >= maxDepth) {
      return;
    }
    for (const entry of safeEntries(dir)) {
      if (entry.isDirectory() && !SKIP.has(entry.name) && !entry.name.startsWith(".") && !/\.(wo|woa|framework|eomodeld)$/.test(entry.name)) {
        visit(path.join(dir, entry.name), depth + 1);
      }
    }
  };
  roots.forEach((root) => visit(root, 0));
  const rank = (project: BuildProject): number =>
    project.packaging === "woapplication" ? 0 : project.packaging === "woframework" ? 1 : project.packaging === "pom" ? 3 : 2;
  return projects.sort((a, b) => rank(a) - rank(b) || a.dir.localeCompare(b.dir));
}

export function goalsFor(project: BuildProject): BuildGoal[] {
  return project.tool === "maven" ? MAVEN_GOALS : ANT_GOALS;
}

export function buildCommandLine(project: BuildProject, goal: BuildGoal): string {
  return [project.command, ...goal.args].join(" ");
}

/**
 * Deploy scripts: the ones configured in wolips.deploy.scripts, then files named deploy* in each
 * project folder or its scripts/, bin/, deploy/, deployment/, or tools/ folder.
 */
export function findDeployScripts(roots: string[], configured: Array<string | ConfiguredScript> = [], projects?: BuildProject[]): DeployScript[] {
  const scripts: DeployScript[] = [];
  const base = roots[0] ?? process.cwd();
  for (const item of configured) {
    const entry = typeof item === "string" ? { command: item } : item;
    if (!entry.command) {
      continue;
    }
    const cwd = entry.cwd ? path.resolve(base, entry.cwd) : base;
    scripts.push({ name: entry.name ?? entry.command, command: entry.command, cwd });
  }
  const folders = new Set<string>([...roots, ...(projects ?? findBuildProjects(roots)).map((item) => item.dir)]);
  const seen = new Set<string>();
  for (const folder of folders) {
    for (const sub of SCRIPT_DIRS) {
      const dir = path.join(folder, sub);
      for (const entry of safeEntries(dir)) {
        const full = path.join(dir, entry.name);
        if (!entry.isFile() || !DEPLOY_SCRIPT.test(entry.name) || seen.has(full)) {
          continue;
        }
        seen.add(full);
        scripts.push({ name: path.relative(base, full) || entry.name, command: scriptCommand(full), cwd: dir });
      }
    }
  }
  return scripts;
}

/** How to run a script file from its own folder. */
export function scriptCommand(file: string): string {
  const name = path.basename(file);
  const quoted = /\s/.test(name) ? `"${name}"` : name;
  const ext = path.extname(name).toLowerCase();
  switch (ext) {
    case ".bat":
    case ".cmd":
      return quoted;
    case ".ps1":
      return `powershell -ExecutionPolicy Bypass -File ${quoted}`;
    case ".py":
      return `python3 ${quoted}`;
    case ".rb":
      return `ruby ${quoted}`;
    default: {
      let executable = false;
      try {
        executable = (fs.statSync(file).mode & 0o111) !== 0;
      } catch {
        executable = false;
      }
      return executable ? `./${quoted}` : `sh ${quoted}`;
    }
  }
}

function safeEntries(dir: string): fs.Dirent[] {
  try {
    return fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

function safeRead(file: string): string {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return "";
  }
}
