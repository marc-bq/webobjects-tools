import * as assert from "assert";
import * as path from "path";
import * as vscode from "vscode";
import { findWoaBundles, javaAttachConfig, javaLaunchConfig, parseClassPathFile, readWoa, splitArgs } from "../launch/woa";

const fixtures = path.resolve(__dirname, "../../src/test/fixtures");
const app = path.join(fixtures, "launch", "MyApp");
const woa = path.join(app, "target", "MyApp.woa");
const roots = { woRoot: "/wo", localRoot: "/local", homeRoot: "/home/me" };

suite("WebObjects launch", () => {
  test("finds .woa bundles in Maven target directories", () => {
    assert.deepStrictEqual(findWoaBundles([app]), [woa]);
    assert.deepStrictEqual(findWoaBundles([fixtures]), [woa]);
  });

  test("reads the class path file of the current platform", () => {
    const bundle = readWoa(woa, roots, "darwin");
    assert.strictEqual(bundle.name, "MyApp");
    assert.strictEqual(bundle.mainClass, "com.example.myapp.Application");
    assert.deepStrictEqual(bundle.jvmOptions, ["-Xmx512m", "-Dmy.flag=a b"]);
    const contents = path.join(woa, "Contents");
    assert.deepStrictEqual(bundle.classPaths, [
      path.join(contents, "Resources", "Java") + path.sep,
      path.join(contents, "Resources", "Java", "myapp.jar"),
      path.join(contents, "Frameworks", "ERExtensions.framework", "Resources", "Java", "ERExtensions.jar"),
      path.normalize("/wo/Library/Frameworks/JavaWebObjects.framework/Resources/Java/javawebobjects.jar"),
      path.normalize("/home/me/Library/Frameworks/Local.framework/Resources/Java/local.jar"),
      path.normalize("/opt/lib/extra.jar"),
    ]);
    assert.strictEqual(readWoa(woa, roots, "linux").mainClass, "com.example.myapp.UnixApplication");
  });

  test("ignores headers it does not know and blank lines", () => {
    const parsed = parseClassPathFile("# JVM == java\n\n# ApplicationClass ==\nA.jar\n");
    assert.strictEqual(parsed.mainClass, undefined);
    assert.deepStrictEqual(parsed.entries, ["A.jar"]);
    assert.deepStrictEqual(splitArgs(`-a "b c" 'd'`), ["-a", "b c", "d"]);
  });

  test("builds a Debugger for Java launch with WO arguments and JVM options", () => {
    const bundle = readWoa(woa, roots, "darwin");
    const config = javaLaunchConfig(
      { name: "Run", port: 6000, autoOpenInBrowser: false, directConnect: true, vmArgs: ["-Dx=1"], args: "-WOAdaptorURL http://x/cgi" },
      bundle,
      ["--add-exports", "java.base/sun.security.action=ALL-UNNAMED"],
    );
    assert.strictEqual(config.type, "java");
    assert.strictEqual(config.request, "launch");
    assert.strictEqual(config.mainClass, "com.example.myapp.Application");
    assert.strictEqual(config.cwd, woa);
    assert.deepStrictEqual(config.classPaths, bundle.classPaths);
    assert.strictEqual(
      config.vmArgs,
      "-Xmx512m -Dmy.flag=a b --add-exports java.base/sun.security.action=ALL-UNNAMED -Dx=1",
    );
    assert.strictEqual(
      config.args,
      "-WOPort 6000 -WOAutoOpenInBrowser false -WODirectConnectEnabled true -WOAdaptorURL http://x/cgi",
    );
  });

  test("launch without an application class asks for mainClass", () => {
    const bundle = { name: "X", dir: "/x.woa", jvmOptions: [], classPaths: ["/a.jar"] };
    assert.throws(() => javaLaunchConfig({}, bundle), /mainClass/);
    assert.strictEqual(javaLaunchConfig({ mainClass: "a.B" }, bundle).mainClass, "a.B");
  });

  test("attach targets the JDWP port", () => {
    assert.deepStrictEqual(javaAttachConfig({ port: 5005 }), {
      type: "java",
      request: "attach",
      name: "WebObjects: attach",
      hostName: "localhost",
      port: 5005,
    });
  });

  test("contributes the webobjects debug type", () => {
    const extension = vscode.extensions.getExtension("marc-bq.webobjects-tools");
    const debuggers = extension?.packageJSON.contributes.debuggers as Array<{ type: string }>;
    assert.ok(debuggers.some((item) => item.type === "webobjects"));
  });
});
