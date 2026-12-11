import * as assert from "assert";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { buildIndex } from "../navigation/componentIndex";
import {
  commonSuperclass,
  componentsDirFor,
  conflicts,
  planComponent,
  suggestJavaLocation,
  superclassImport,
  validComponentName,
  writePlan,
} from "../wizard/newComponent";

const fixtures = path.resolve(__dirname, "../../src/test/fixtures");
const components = path.join(fixtures, "navigation", "app", "Components");

suite("New component wizard", () => {
  test("plans an HTML and WOD component with its Java class", () => {
    const files = planComponent({
      name: "Invoice",
      componentsDir: "/p/Components",
      javaDir: "/p/src/main/java/com/example",
      packageName: "com.example",
      superclass: "ERXComponent",
      superclassImport: "er.extensions.components.ERXComponent",
      template: "wod",
      api: true,
    });
    assert.deepStrictEqual(
      files.map((item) => item.file),
      [
        path.normalize("/p/Components/Invoice.wo/Invoice.html"),
        path.normalize("/p/Components/Invoice.wo/Invoice.wod"),
        path.normalize("/p/Components/Invoice.wo/Invoice.woo"),
        path.normalize("/p/Components/Invoice.api"),
        path.normalize("/p/src/main/java/com/example/Invoice.java"),
      ],
    );
    assert.strictEqual(
      files[4].content,
      [
        "package com.example;",
        "",
        "import com.webobjects.appserver.WOContext;",
        "import er.extensions.components.ERXComponent;",
        "",
        "public class Invoice extends ERXComponent {",
        "    public Invoice(WOContext context) {",
        "        super(context);",
        "    }",
        "}",
        "",
      ].join("\n"),
    );
    assert.ok(files[3].content.includes('<wo class="Invoice"'));
  });

  test("inline components have no WOD, and same-package superclasses need no import", () => {
    const files = planComponent({
      name: "Box",
      componentsDir: "/c",
      javaDir: "/j/app",
      packageName: "app",
      superclass: "BasePage",
      superclassImport: "app.BasePage",
      template: "inline",
      api: false,
    });
    assert.deepStrictEqual(files.map((item) => path.basename(item.file)), ["Box.html", "Box.woo", "Box.java"]);
    assert.strictEqual(files[0].content, "<wo:WOComponentContent />\n");
    assert.ok(!files[2].content.includes("import app.BasePage"));
  });

  test("suggests the Java folder and package of sibling components", () => {
    const index = buildIndex([fixtures]);
    const location = suggestJavaLocation(index, components);
    assert.deepStrictEqual(location, { javaDir: path.join(fixtures, "navigation", "app", "Sources"), packageName: "app" });
    assert.strictEqual(componentsDirFor(index, path.join(components, "Main.wo", "Main.wod")), components);
    assert.strictEqual(superclassImport(index, "BasePage", components), "app.BasePage");
    assert.strictEqual(superclassImport(index, "WOComponent", components), "com.webobjects.appserver.WOComponent");
    assert.strictEqual(commonSuperclass(index), "BasePage");
  });

  test("validates names and refuses to overwrite", () => {
    assert.ok(validComponentName("2Bad"));
    assert.strictEqual(validComponentName("Good_1"), undefined);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wolips-wizard-"));
    const plan = planComponent({ name: "Card", componentsDir: dir, javaDir: dir, packageName: "", superclass: "WOComponent", template: "wod", api: false });
    assert.deepStrictEqual(conflicts(plan), []);
    writePlan(plan);
    assert.ok(fs.readFileSync(path.join(dir, "Card.java"), "utf8").startsWith("import com.webobjects.appserver.WOComponent;\nimport com.webobjects.appserver.WOContext;"));
    assert.ok(conflicts(plan).length > 0);
    assert.throws(() => writePlan(plan));
  });
});
