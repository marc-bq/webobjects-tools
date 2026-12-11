import * as assert from "assert";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { constantName, generateModel, javaType, optionsForModel, parseEOGen, writeGenerated } from "../eomodel/eogenerator";
import { EOModel } from "../eomodel/model";

const fixtures = path.resolve(__dirname, "../../src/test/fixtures/eomodel");
const shop = path.join(fixtures, "Shop.eomodeld");

function options(dir: string) {
  return { destination: dir, subclassDestination: dir, packageDirs: true, superclass: "er.extensions.eof.ERXGenericRecord", style: "wonder" as const, refModels: [] };
}

suite("EOGenerator", () => {
  test("reads .eogen flags relative to the project folder", () => {
    assert.deepStrictEqual(parseEOGen(' -destination Sources -packagedirs -refmodel "A B.eomodeld" -refmodel C.eomodeld'), {
      destination: ["Sources"],
      packagedirs: true,
      refmodel: ["A B.eomodeld", "C.eomodeld"],
    });
    const resolved = optionsForModel(shop, { superclass: "X", style: "plain" });
    assert.strictEqual(resolved.destination, path.join(fixtures, "Sources"));
    assert.strictEqual(resolved.subclassDestination, path.join(fixtures, "Sources"));
    assert.ok(resolved.packageDirs);
    assert.strictEqual(resolved.style, "plain");
  });

  test("maps prototypes and value classes to Java types", () => {
    const empty = new Map();
    const attribute = (fields: Record<string, string>) => ({ name: "a", fields, classProperty: true, locking: false, primaryKey: false });
    assert.strictEqual(javaType(attribute({ prototypeName: "varchar255" }), new Map([["varchar255", { valueClassName: "NSString" }]])), "String");
    assert.strictEqual(javaType(attribute({ prototypeName: "id" }), empty), "Integer");
    assert.strictEqual(javaType(attribute({ prototypeName: "amount" }), empty), "java.math.BigDecimal");
    assert.strictEqual(javaType(attribute({ valueClassName: "NSNumber", valueType: "c" }), empty), "Boolean");
    assert.strictEqual(javaType(attribute({ valueClassName: "NSCalendarDate" }), empty), "NSTimestamp");
    assert.strictEqual(javaType(attribute({ valueClassName: "com.example.Money" }), empty), "com.example.Money");
    assert.strictEqual(javaType(attribute({}), empty), "Object");
    assert.strictEqual(constantName("fullName"), "FULL_NAME");
    assert.strictEqual(constantName("customerID"), "CUSTOMER_ID");
    assert.strictEqual(constantName("URLString"), "URL_STRING");
  });

  test("generates base classes with keys, accessors, relationships, and create()", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wolips-eogen-"));
    const files = generateModel(EOModel.load(shop), options(dir));
    assert.deepStrictEqual(
      files.map((item) => path.relative(dir, item.file)),
      [
        path.join("com", "example", "shop", "_Customer.java"),
        path.join("com", "example", "shop", "Customer.java"),
        path.join("com", "example", "shop", "_Order.java"),
        path.join("com", "example", "shop", "Order.java"),
      ],
    );
    const customer = files[0].content;
    assert.ok(customer.includes("public abstract class _Customer extends er.extensions.eof.ERXGenericRecord {"));
    assert.ok(customer.includes('public static final ERXKey<String> FULL_NAME = new ERXKey<String>("fullName");'));
    assert.ok(customer.includes('public static final String EMAIL_KEY = "email";'));
    assert.ok(!customer.includes('"id"'), "the primary key is not a class property");
    assert.ok(customer.includes("public NSArray<com.example.shop.Order> orders() {"));
    assert.ok(customer.includes("public void addToOrdersRelationship(com.example.shop.Order object) {"));
    assert.ok(customer.includes("public static Customer createCustomer(EOEditingContext editingContext, String email) {"));
    const order = files[2].content;
    assert.ok(order.includes("public void setCustomerRelationship(com.example.shop.Customer value) {"));
    assert.ok(order.includes("public static Order createOrder(EOEditingContext editingContext, java.math.BigDecimal total, com.example.shop.Customer customer) {"));
    assert.strictEqual(files[1].content, "package com.example.shop;\n\npublic class Customer extends _Customer {\n}\n");
  });

  test("writes base classes when they change and never overwrites subclasses", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wolips-eogen-"));
    const model = EOModel.load(shop);
    assert.strictEqual(writeGenerated(generateModel(model, options(dir))).length, 4);
    const sub = path.join(dir, "com", "example", "shop", "Customer.java");
    fs.writeFileSync(sub, "// edited by hand\n");
    const again = generateModel(model, options(dir));
    assert.strictEqual(again.find((item) => item.file === sub)?.write, false);
    assert.deepStrictEqual(writeGenerated(again), []);
    assert.strictEqual(fs.readFileSync(sub, "utf8"), "// edited by hand\n");
  });

  test("plain style leaves out ERXKey", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wolips-eogen-"));
    const files = generateModel(EOModel.load(shop), { ...options(dir), style: "plain", superclass: "EOGenericRecord" });
    assert.ok(!files[0].content.includes("ERXKey"));
    assert.ok(!files[0].content.includes("er.extensions"));
    assert.ok(files[0].content.includes("extends EOGenericRecord {"));
  });
});
