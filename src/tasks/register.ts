import * as path from "path";
import * as vscode from "vscode";
import {
  buildCommandLine,
  BuildProject,
  ConfiguredScript,
  DeployScript,
  findBuildProjects,
  findDeployScripts,
  goalsFor,
} from "./projects";

export const TASK_TYPE = "webobjects";

interface WebObjectsTaskDefinition extends vscode.TaskDefinition {
  action: "build" | "deploy";
  /** Project folder for build, script command for deploy. */
  target: string;
  goal?: string;
}

export function registerTasks(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.tasks.registerTaskProvider(TASK_TYPE, {
      provideTasks: () => allTasks(),
      resolveTask: (task) => resolveTask(task),
    }),
    vscode.commands.registerCommand("wolips.build", async () => {
      await runBuild();
    }),
    vscode.commands.registerCommand("wolips.deploy", async () => {
      await runDeploy();
    }),
  );
}

function roots(): string[] {
  return (vscode.workspace.workspaceFolders ?? []).map((folder) => folder.uri.fsPath);
}

function configuredScripts(): Array<string | ConfiguredScript> {
  return vscode.workspace.getConfiguration("wolips").get<Array<string | ConfiguredScript>>("deploy.scripts") ?? [];
}

function allTasks(): vscode.Task[] {
  const projects = findBuildProjects(roots());
  const tasks: vscode.Task[] = [];
  for (const project of projects) {
    for (const goal of goalsFor(project)) {
      tasks.push(buildTask(project, goal.label));
    }
  }
  for (const script of findDeployScripts(roots(), configuredScripts(), projects)) {
    tasks.push(deployTask(script));
  }
  return tasks;
}

function resolveTask(task: vscode.Task): vscode.Task | undefined {
  const definition = task.definition as WebObjectsTaskDefinition;
  if (definition.action === "build") {
    const project = findBuildProjects([definition.target], 0)[0];
    return project ? buildTask(project, definition.goal ?? goalsFor(project)[0].label, definition) : undefined;
  }
  if (definition.action === "deploy") {
    const folder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? "";
    return deployTask({ name: definition.target, command: definition.target, cwd: folder }, definition);
  }
  return undefined;
}

function folderOf(dir: string): vscode.WorkspaceFolder | vscode.TaskScope {
  return vscode.workspace.getWorkspaceFolder(vscode.Uri.file(dir)) ?? vscode.TaskScope.Workspace;
}

function buildTask(project: BuildProject, goalLabel: string, definition?: WebObjectsTaskDefinition): vscode.Task {
  const goal = goalsFor(project).find((item) => item.label === goalLabel) ?? { label: goalLabel, args: goalLabel.split(/\s+/) };
  const task = new vscode.Task(
    definition ?? { type: TASK_TYPE, action: "build", target: project.dir, goal: goal.label },
    folderOf(project.dir),
    `${project.tool === "maven" ? "mvn" : "ant"} ${goal.label}: ${project.name}`,
    "WebObjects",
    new vscode.ShellExecution(buildCommandLine(project, goal), { cwd: project.dir }),
    project.tool === "maven" ? [] : ["$javac"],
  );
  task.group = goal.label.includes("clean") && goal.args.length === 1 ? vscode.TaskGroup.Clean : vscode.TaskGroup.Build;
  task.detail = `${project.tool === "maven" ? project.packaging ?? "maven" : "ant"} · ${vscode.workspace.asRelativePath(project.dir)}`;
  return task;
}

function deployTask(script: DeployScript, definition?: WebObjectsTaskDefinition): vscode.Task {
  const task = new vscode.Task(
    definition ?? { type: TASK_TYPE, action: "deploy", target: script.command },
    folderOf(script.cwd),
    `deploy: ${script.name}`,
    "WebObjects",
    new vscode.ShellExecution(script.command, { cwd: script.cwd }),
    [],
  );
  task.detail = `${script.command} · in ${vscode.workspace.asRelativePath(script.cwd)}`;
  task.presentationOptions = { reveal: vscode.TaskRevealKind.Always, focus: true };
  return task;
}

async function runBuild(): Promise<void> {
  const projects = findBuildProjects(roots());
  if (projects.length === 0) {
    void vscode.window.showInformationMessage("No pom.xml or build.xml found in the workspace.");
    return;
  }
  const project =
    projects.length === 1
      ? projects[0]
      : (
          await vscode.window.showQuickPick(
            projects.map((item) => ({ label: item.name, description: `${item.tool} · ${item.packaging ?? ""} · ${vscode.workspace.asRelativePath(item.dir)}`, item })),
            { title: "Project to build" },
          )
        )?.item;
  if (!project) {
    return;
  }
  const goal = await vscode.window.showQuickPick(
    goalsFor(project).map((item) => ({ label: item.label, description: buildCommandLine(project, item) })),
    { title: `Build ${project.name}` },
  );
  if (!goal) {
    return;
  }
  await vscode.tasks.executeTask(buildTask(project, goal.label));
}

async function runDeploy(): Promise<void> {
  const scripts = findDeployScripts(roots(), configuredScripts());
  if (scripts.length === 0) {
    const open = "Open Settings";
    const choice = await vscode.window.showInformationMessage(
      "No deploy script found. Name a script deploy* (in the project, scripts/, bin/, or deploy/), or list commands in wolips.deploy.scripts.",
      open,
    );
    if (choice === open) {
      await vscode.commands.executeCommand("workbench.action.openSettings", "wolips.deploy.scripts");
    }
    return;
  }
  const picked = await vscode.window.showQuickPick(
    scripts.map((item) => ({ label: item.name, description: `${item.command} · ${path.basename(item.cwd)}`, item })),
    { title: "Deploy with" },
  );
  if (!picked) {
    return;
  }
  const confirm = "Run";
  const answer = await vscode.window.showWarningMessage(`Run ${picked.item.command} in ${vscode.workspace.asRelativePath(picked.item.cwd)}?`, { modal: true }, confirm);
  if (answer === confirm) {
    await vscode.tasks.executeTask(deployTask(picked.item));
  }
}
