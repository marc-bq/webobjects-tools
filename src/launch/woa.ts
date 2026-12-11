import * as fs from "fs";
import * as os from "os";
import * as path from "path";

export interface WoaBundle {
  /** Application name, from the bundle directory name. */
  name: string;
  /** Absolute path of the .woa directory. */
  dir: string;
  mainClass?: string;
  /** JVM options written into the bundle's class path file. */
  jvmOptions: string[];
  /** Class path entries with APPROOT, WOROOT, LOCALROOT, and HOMEROOT expanded. */
  classPaths: string[];
  /** The class path file that was read. */
  classPathFile?: string;
}

export interface WoRoots {
  woRoot: string;
  localRoot: string;
  homeRoot: string;
}

export const DEFAULT_ROOTS: WoRoots = {
  woRoot: process.platform === "win32" ? "C:\\Apple" : "/System",
  localRoot: process.platform === "win32" ? "C:\\Apple\\Local" : "/",
  homeRoot: os.homedir(),
};

const BUILD_DIRS = ["target", "build", "dist"];
const SKIP = new Set(["node_modules", ".git", "src", "Sources", "Components", "Resources", "WebServerResources"]);

/**
 * .woa bundles built in the workspace: Maven puts them in target/, Ant in build/ or dist/.
 * Maven bundles come first, then the shallower ones.
 */
export function findWoaBundles(roots: string[], maxDepth = 3): string[] {
  const found: Array<{ dir: string; rank: number; depth: number }> = [];
  const visit = (dir: string, depth: number): void => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) {
        continue;
      }
      const full = path.join(dir, entry.name);
      const rank = BUILD_DIRS.indexOf(entry.name);
      if (rank >= 0) {
        for (const child of safeList(full)) {
          if (child.endsWith(".woa")) {
            found.push({ dir: path.join(full, child), rank, depth });
          }
        }
        continue;
      }
      if (depth < maxDepth && !SKIP.has(entry.name) && !entry.name.startsWith(".") && !entry.name.endsWith(".woa")) {
        visit(full, depth + 1);
      }
    }
  };
  for (const root of roots) {
    visit(root, 0);
  }
  return found.sort((a, b) => a.rank - b.rank || a.depth - b.depth || a.dir.localeCompare(b.dir)).map((item) => item.dir);
}

/** The class path files of a bundle, the current platform's first. */
export function classPathFiles(woaDir: string, platform: NodeJS.Platform = process.platform): string[] {
  const contents = path.join(woaDir, "Contents");
  const mac = path.join(contents, "MacOS", "MacOSClassPath.txt");
  const unix = path.join(contents, "UNIX", "UNIXClassPath.txt");
  const windows = path.join(contents, "Windows", "CLSSPATH.TXT");
  const order = platform === "win32" ? [windows, unix, mac] : platform === "darwin" ? [mac, unix, windows] : [unix, mac, windows];
  return order.filter((file) => fs.existsSync(file));
}

export function readWoa(woaDir: string, roots: WoRoots = DEFAULT_ROOTS, platform: NodeJS.Platform = process.platform): WoaBundle {
  const dir = path.resolve(woaDir);
  const bundle: WoaBundle = { name: path.basename(dir).replace(/\.woa$/, ""), dir, jvmOptions: [], classPaths: [] };
  const file = classPathFiles(dir, platform)[0];
  if (!file) {
    return bundle;
  }
  bundle.classPathFile = file;
  const parsed = parseClassPathFile(fs.readFileSync(file, "utf8"));
  bundle.mainClass = parsed.mainClass;
  bundle.jvmOptions = parsed.jvmOptions;
  const expand = { APPROOT: path.join(dir, "Contents"), WOROOT: roots.woRoot, LOCALROOT: roots.localRoot, HOMEROOT: roots.homeRoot };
  bundle.classPaths = parsed.entries.map((entry) => expandEntry(entry, expand));
  return bundle;
}

export function parseClassPathFile(text: string): { mainClass?: string; jvmOptions: string[]; entries: string[] } {
  let mainClass: string | undefined;
  let jvmOptions: string[] = [];
  const entries: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) {
      continue;
    }
    if (line.startsWith("#")) {
      const header = /^#\s*(\w+)\s*==\s*(.*)$/.exec(line);
      if (header?.[1] === "ApplicationClass" && header[2].trim()) {
        mainClass = header[2].trim();
      } else if (header?.[1] === "JVMOptions") {
        jvmOptions = splitArgs(header[2]);
      }
      continue;
    }
    entries.push(line);
  }
  return { mainClass, jvmOptions, entries };
}

function expandEntry(entry: string, roots: Record<string, string>): string {
  const match = /^(APPROOT|WOROOT|LOCALROOT|HOMEROOT)(?=[\\/]|$)/.exec(entry);
  const expanded = match ? roots[match[1]] + entry.slice(match[1].length) : entry;
  return path.normalize(expanded.replace(/[\\/]/g, path.sep));
}

/** Splits a command line on spaces, keeping quoted parts together. */
export function splitArgs(value: string | string[] | undefined): string[] {
  if (value === undefined) {
    return [];
  }
  if (Array.isArray(value)) {
    return value.filter((item) => item !== "");
  }
  const args: string[] = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(value))) {
    args.push(match[1] ?? match[2] ?? match[3]);
  }
  return args;
}

function safeList(dir: string): string[] {
  try {
    return fs.readdirSync(dir);
  } catch {
    return [];
  }
}

export interface WebObjectsLaunchConfig {
  name?: string;
  request?: string;
  woa?: string;
  mainClass?: string;
  port?: number;
  autoOpenInBrowser?: boolean;
  directConnect?: boolean;
  vmArgs?: string | string[];
  args?: string | string[];
  env?: Record<string, string>;
  hostName?: string;
  [key: string]: unknown;
}

/** The Debugger for Java configuration that runs a .woa bundle. */
export function javaLaunchConfig(
  config: WebObjectsLaunchConfig,
  bundle: WoaBundle,
  defaultVmArgs: string[] = [],
): Record<string, unknown> {
  const mainClass = config.mainClass ?? bundle.mainClass;
  if (!mainClass) {
    throw new Error(`No application class in ${bundle.classPathFile ?? bundle.dir}. Set "mainClass" in the launch configuration.`);
  }
  const woArgs = [
    "-WOPort",
    String(config.port ?? 55555),
    "-WOAutoOpenInBrowser",
    String(config.autoOpenInBrowser ?? true),
  ];
  if (config.directConnect !== undefined) {
    woArgs.push("-WODirectConnectEnabled", String(config.directConnect));
  }
  return {
    type: "java",
    request: "launch",
    name: config.name ?? `WebObjects: ${bundle.name}`,
    mainClass,
    classPaths: bundle.classPaths,
    cwd: bundle.dir,
    vmArgs: [...bundle.jvmOptions, ...defaultVmArgs, ...splitArgs(config.vmArgs)].join(" "),
    args: [...woArgs, ...splitArgs(config.args)].map(quoteArg).join(" "),
    env: config.env ?? {},
    console: "integratedTerminal",
  };
}

/** The Debugger for Java configuration that attaches to a running application's JDWP port. */
export function javaAttachConfig(config: WebObjectsLaunchConfig): Record<string, unknown> {
  return {
    type: "java",
    request: "attach",
    name: config.name ?? "WebObjects: attach",
    hostName: config.hostName ?? "localhost",
    port: config.port ?? 8000,
  };
}

function quoteArg(arg: string): string {
  return /\s/.test(arg) ? `"${arg.replace(/"/g, '\\"')}"` : arg;
}
