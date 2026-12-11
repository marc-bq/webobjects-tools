import * as assert from "assert";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as vscode from "vscode";
import { EOModel } from "../eomodel/model";
import { canon, parseOpenStep, parsePlist, patchOpenStep, PlistData, PlistTyped, SourceSpans, writePlist } from "../eomodel/plist";

const fixtures = path.resolve(__dirname, "../../src/test/fixtures/eomodel");

function copyModel(name: string): string {
  const target = fs.mkdtempSync(path.join(os.tmpdir(), "wolips-eomodel-"));
  const dir = path.join(target, name);
  fs.mkdirSync(dir);
  for (const file of fs.readdirSync(path.join(fixtures, name))) {
    fs.copyFileSync(path.join(fixtures, name, file), path.join(dir, file));
  }
  return dir;
}

function read(file: string): string {
  return fs.readFileSync(file, "utf8");
}

/** Lines of `after` that are not in `before`, and the other way round. */
function changedLines(before: string, after: string): { added: string[]; removed: string[] } {
  const a = before.split("\n");
  const b = after.split("\n");
  return { added: b.filter((line) => !a.includes(line)), removed: a.filter((line) => !b.includes(line)) };
}

suite("Property lists", () => {
  test("parse OpenStep strings, escapes, data, and comments", () => {
    const value = parsePlist(`// comment
{ a = "x\\ny\\"z"; b = <0fA1 2b>; /* c */ c = (1, two, "3 4"); d = {}; }`);
    assert.strictEqual(canon(value), canon({ a: 'x\ny"z', b: new PlistData("0fA12b"), c: ["1", "two", "3 4"], d: {} }));
  });

  test("parse and write XML property lists with types", () => {
    const text = read(path.join(fixtures, "Xml.eomodeld", "Note.plist"));
    const value = parsePlist(text) as Record<string, unknown>;
    assert.ok(value.isReadOnly instanceof PlistTyped);
    assert.strictEqual(writePlist(parsePlist(text), "xml"), text);
  });

  test("patching an unchanged file returns its exact text", () => {
    for (const file of ["index.eomodeld", "Customer.plist", "Order.plist", "Order.fspec"]) {
      const text = read(path.join(fixtures, "Shop.eomodeld", file));
      const spans: SourceSpans = new WeakMap();
      assert.strictEqual(patchOpenStep(text, spans, parseOpenStep(text, spans)), text, file);
    }
  });

  test("patching changes only what was edited and keeps key order", () => {
    const text = "{\n    b = 1; \n    d = (x, y); \n    e = {f = g; }; \n}\n";
    const spans: SourceSpans = new WeakMap();
    const value = parseOpenStep(text, spans) as Record<string, unknown>;
    value.b = "2";
    value.c = "new";
    delete value.e;
    (value.d as string[]).push("z");
    assert.strictEqual(patchOpenStep(text, spans, value as never), "{\n    b = 2; \n    c = new; \n    d = (x, y, z); \n}\n");
  });
});

suite("EOModel", () => {
  test("loads entities, attributes, relationships, and unknown keys", () => {
    const model = EOModel.load(path.join(fixtures, "Shop.eomodeld"));
    const view = model.view();
    assert.strictEqual(view.name, "Shop");
    assert.deepStrictEqual(view.fields, { EOModelVersion: "2.1", adaptorName: "JDBC" });
    assert.deepStrictEqual(view.entities.map((item) => item.name), ["Customer", "Order"]);
    const customer = view.entities[0];
    const fullName = customer.attributes.find((item) => item.name === "fullName")!;
    assert.strictEqual(fullName.fields.columnName, "full_name");
    assert.ok(fullName.classProperty);
    assert.ok(!fullName.primaryKey);
    assert.ok(customer.attributes.find((item) => item.name === "id")!.primaryKey);
    assert.deepStrictEqual(customer.relationships[0], {
      name: "orders",
      fields: { destination: "Order", isToMany: "Y", deleteRule: "EODeleteRuleCascade", joinSemantic: "EOInnerJoin" },
      joins: "id=customerID",
      classProperty: true,
    });
    assert.deepStrictEqual(customer.otherKeys, ["fetchSpecificationDictionary", "userInfo"]);
    assert.ok(!view.dirty);
  });

  test("saving without edits writes nothing", () => {
    const dir = copyModel("Shop.eomodeld");
    const model = EOModel.load(dir);
    assert.deepStrictEqual(model.save(), []);
  });

  test("editing an attribute changes one line and keeps unknown keys", () => {
    const dir = copyModel("Shop.eomodeld");
    const before = read(path.join(dir, "Customer.plist"));
    const model = EOModel.load(dir);
    model.updateAttribute("Customer", "email", "columnName", "email_address");
    assert.ok(model.dirty);
    assert.deepStrictEqual(model.save(), [path.join(dir, "Customer.plist")]);
    const after = read(path.join(dir, "Customer.plist"));
    assert.deepStrictEqual(changedLines(before, after), {
      added: ['        {allowsNull = N; columnName = "email_address"; name = email; prototypeName = varchar255; }, '],
      removed: ["        {allowsNull = N; columnName = email; name = email; prototypeName = varchar255; }, "],
    });
    assert.ok(after.includes('userInfo = {"_EntityModeler" = {generateSource = NO; }; }; '));
    assert.ok(!model.dirty);
  });

  test("adding an attribute and a relationship updates class properties", () => {
    const dir = copyModel("Shop.eomodeld");
    const model = EOModel.load(dir);
    model.addAttribute("Order", "placedAt", { prototypeName: "dateTime" });
    model.setAttributeFlag("Order", "placedAt", "classProperty", true);
    model.addRelationship("Order", "lines", "Customer", true, "id=customerID");
    model.save();
    const order = EOModel.load(dir).entityView("Order");
    const placedAt = order.attributes.find((item) => item.name === "placedAt")!;
    assert.deepStrictEqual(placedAt.fields, { columnName: "placedAt", prototypeName: "dateTime", allowsNull: "Y" });
    assert.ok(placedAt.classProperty);
    assert.strictEqual(order.relationships.find((item) => item.name === "lines")?.joins, "id=customerID");
    assert.ok(read(path.join(dir, "Order.plist")).includes("classProperties = (customer, lines, placedAt, total); "));
  });

  test("renaming an attribute follows class properties, keys, and joins in other entities", () => {
    const dir = copyModel("Shop.eomodeld");
    const model = EOModel.load(dir);
    model.renameAttribute("Order", "customerID", "buyerID");
    model.save();
    const reloaded = EOModel.load(dir);
    const order = reloaded.entityView("Order");
    assert.ok(order.attributes.find((item) => item.name === "buyerID")!.locking);
    assert.strictEqual(order.relationships[0].joins, "buyerID=id");
    assert.strictEqual(reloaded.entityView("Customer").relationships[0].joins, "id=buyerID");
  });

  test("renaming an entity renames its files and follows destinations and the index", () => {
    const dir = copyModel("Shop.eomodeld");
    const model = EOModel.load(dir);
    model.renameEntity("Order", "Purchase");
    model.save();
    assert.ok(!fs.existsSync(path.join(dir, "Order.plist")));
    assert.ok(fs.existsSync(path.join(dir, "Purchase.plist")));
    assert.ok(fs.existsSync(path.join(dir, "Purchase.fspec")));
    const reloaded = EOModel.load(dir);
    assert.deepStrictEqual(reloaded.entityNames(), ["Customer", "Purchase"]);
    assert.strictEqual(reloaded.entityView("Customer").relationships[0].fields.destination, "Purchase");
    assert.ok(read(path.join(dir, "index.eomodeld")).includes('internalInfo = {"_javaClientClassPackageName" = "com.example.shop.client"; }; '));
  });

  test("adding and removing entities updates the index and files", () => {
    const dir = copyModel("Shop.eomodeld");
    const model = EOModel.load(dir);
    model.addEntity("Product");
    model.addAttribute("Product", "id", { prototypeName: "id" });
    model.setAttributeFlag("Product", "id", "primaryKey", true);
    model.removeEntity("Order");
    model.save();
    assert.ok(!fs.existsSync(path.join(dir, "Order.plist")));
    assert.ok(!fs.existsSync(path.join(dir, "Order.fspec")));
    const reloaded = EOModel.load(dir);
    assert.deepStrictEqual(reloaded.entityNames(), ["Customer", "Product"]);
    assert.ok(reloaded.entityView("Product").attributes[0].primaryKey);
    assert.throws(() => model.addEntity("Customer"), /already exists/);
    assert.throws(() => model.addEntity("bad name"), /not a valid name/);
  });

  test("XML models are saved as XML", () => {
    const dir = copyModel("Xml.eomodeld");
    const model = EOModel.load(dir);
    assert.strictEqual(model.entityView("Note").attributes[0].fields.width, "1000");
    model.updateAttribute("Note", "text", "columnName", "TEXT");
    model.save();
    const text = read(path.join(dir, "Note.plist"));
    assert.ok(text.startsWith("<?xml"));
    assert.ok(text.includes("<integer>1000</integer>"));
    assert.ok(text.includes("<key>columnName</key>\n\t\t\t<string>TEXT</string>"));
    assert.ok(text.includes("<true/>"));
  });

  test("the EOModel editor opens index.eomodeld", async () => {
    const extension = vscode.extensions.getExtension("marc-bq.webobjects-tools");
    await extension?.activate();
    const dir = copyModel("Shop.eomodeld");
    await vscode.commands.executeCommand("vscode.openWith", vscode.Uri.file(path.join(dir, "index.eomodeld")), "wolips.eomodelEditor");
    const tab = vscode.window.tabGroups.activeTabGroup.activeTab;
    assert.ok(tab?.input instanceof vscode.TabInputCustom);
    assert.strictEqual((tab.input as vscode.TabInputCustom).viewType, "wolips.eomodelEditor");
    await vscode.commands.executeCommand("workbench.action.closeActiveEditor");
  });
});
