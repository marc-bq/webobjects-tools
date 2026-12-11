import * as assert from "assert";
import * as path from "path";
import * as vscode from "vscode";
import { buildCommandLine, findBuildProjects, findDeployScripts, goalsFor } from "../tasks/projects";

const launch = path.resolve(__dirname, "../../src/test/fixtures/launch");
const app = path.join(launch, "MyApp");

suite("Build and deploy tasks", () => {
  test("finds Maven applications before Ant projects", () => {
    const projects = findBuildProjects([launch]);
    assert.deepStrictEqual(
      projects.map((item) => [item.name, item.tool, item.packaging, item.command]),
      [
        ["MyApp", "maven", "woapplication", "mvn"],
        ["OldFramework", "ant", undefined, "ant"],
      ],
    );
    assert.strictEqual(buildCommandLine(projects[0], goalsFor(projects[0])[1]), "mvn clean package");
    assert.strictEqual(buildCommandLine(projects[1], goalsFor(projects[1])[0]), "ant");
  });

  test("finds deploy scripts and puts configured commands first", () => {
    const scripts = findDeployScripts([launch], ["./release.sh prod", { name: "Remote", command: "fab deploy", cwd: "MyApp" }]);
    assert.deepStrictEqual(
      scripts.map((item) => [item.name, item.command, path.relative(launch, item.cwd)]),
      [
        ["./release.sh prod", "./release.sh prod", ""],
        ["Remote", "fab deploy", "MyApp"],
        [path.join("MyApp", "deploy_staging.sh"), "sh deploy_staging.sh", "MyApp"],
        [path.join("MyApp", "scripts", "deploy-prod.sh"), "./deploy-prod.sh", path.join("MyApp", "scripts")],
      ],
    );
  });

  test("provides webobjects tasks", async () => {
    const extension = vscode.extensions.getExtension("marc-bq.webobjects-tools");
    await extension?.activate();
    const tasks = await vscode.tasks.fetchTasks({ type: "webobjects" });
    const names = tasks.map((task) => task.name);
    assert.ok(names.includes("mvn package: MyApp"), names.join(", "));
    assert.ok(names.includes("ant build: OldFramework"), names.join(", "));
    assert.ok(names.some((name) => name.startsWith("deploy: ") && name.endsWith("deploy-prod.sh")), names.join(", "));
    const app = tasks.find((task) => task.name === "mvn clean install: MyApp")!;
    assert.strictEqual((app.execution as vscode.ShellExecution).commandLine, "mvn clean install");
    assert.strictEqual(app.group?.id, vscode.TaskGroup.Build.id);
  });
});
