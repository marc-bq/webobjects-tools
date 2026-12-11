import * as assert from "assert";
import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";
import * as oniguruma from "vscode-oniguruma";
import * as vsctm from "vscode-textmate";

const root = path.resolve(__dirname, "../..");

interface Tokenized {
  text: string;
  scopes: string[];
}

async function createRegistry(injections: boolean): Promise<vsctm.Registry> {
  const wasmPath = path.join(root, "node_modules", "vscode-oniguruma", "release", "onig.wasm");
  const wasm = fs.readFileSync(wasmPath);
  await oniguruma.loadWASM(wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength));
  const onigLib = Promise.resolve({
    createOnigScanner(patterns: string[]) {
      return new oniguruma.OnigScanner(patterns);
    },
    createOnigString(value: string) {
      return new oniguruma.OnigString(value);
    },
  });

  const grammars: Record<string, string> = {
    "source.wod": path.join(root, "syntaxes", "wod.tmLanguage.json"),
    "source.woo": path.join(root, "syntaxes", "woo.tmLanguage.json"),
    "text.xml.woapi": path.join(root, "syntaxes", "api.tmLanguage.json"),
    "text.html.webobjects": path.join(root, "syntaxes", "html-webobjects.injection.tmLanguage.json"),
    "text.html.basic": path.join(vscode.env.appRoot, "extensions", "html", "syntaxes", "html.tmLanguage.json"),
  };

  return new vsctm.Registry({
    onigLib,
    loadGrammar: async (scopeName: string) => {
      const file = grammars[scopeName];
      if (!file || !fs.existsSync(file)) {
        return null;
      }
      const content = fs.readFileSync(file, "utf8");
      return vsctm.parseRawGrammar(content, file);
    },
    getInjections: (scopeName: string) => {
      if (injections && scopeName === "text.html.basic") {
        return ["text.html.webobjects"];
      }
      return [];
    },
  });
}

async function tokenize(scopeName: string, source: string, injections = false): Promise<Tokenized[]> {
  const registry = await createRegistry(injections);
  const grammar = await registry.loadGrammar(scopeName);
  assert.ok(grammar, `grammar ${scopeName} should load`);
  const lines = source.split(/\r?\n/);
  let ruleStack = vsctm.INITIAL;
  const tokens: Tokenized[] = [];
  for (const line of lines) {
    const result = grammar.tokenizeLine(line, ruleStack);
    ruleStack = result.ruleStack;
    for (const token of result.tokens) {
      tokens.push({
        text: line.slice(token.startIndex, token.endIndex),
        scopes: token.scopes,
      });
    }
  }
  registry.dispose();
  return tokens;
}

function scopesOf(tokens: Tokenized[], text: string): string[] {
  const found =
    tokens.find((token) => token.text === text) ??
    tokens.find((token) => token.text.includes(text));
  assert.ok(found, `expected a token containing ${JSON.stringify(text)}`);
  return found.scopes;
}

function assertScope(tokens: Tokenized[], text: string, scope: string): void {
  const scopes = scopesOf(tokens, text);
  assert.ok(
    scopes.some((item) => item.includes(scope)),
    `expected ${JSON.stringify(text)} to include ${scope}, got ${scopes.join(" ")}`,
  );
}

suite("TextMate grammars", () => {
  test("highlights .wod element names, types, keys, strings, key paths, and comments", async () => {
    const source = fs.readFileSync(path.join(root, "examples", "Main.wo", "Main.wod"), "utf8");
    const tokens = await tokenize("source.wod", source);
    assertScope(tokens, "// Sample", "comment.line");
    assertScope(tokens, "Block comments", "comment.block");
    assertScope(tokens, "PageTitle", "entity.name.function.element.wod");
    assertScope(tokens, "WOString", "support.class.component.wod");
    assertScope(tokens, "value", "variable.parameter.binding.wod");
    assertScope(tokens, "WOLips", "string.quoted.double.wod");
    assertScope(tokens, "NO", "constant.language.boolean.wod");
    assertScope(tokens, "session.user.name", "variable.other.keypath.wod");
    assertScope(tokens, "^parentTitle", "variable.language.parent-binding.wod");
    assertScope(tokens, "?searchText", "variable.language.form-value.wod");
    assertScope(tokens, "12", "constant.numeric.wod");
    assertScope(tokens, "Details", "string.quoted.single.wod");
    assertScope(tokens, "YES", "constant.language.boolean.wod");
  });

  test("injects WebObjects tags and $ bindings into HTML", async () => {
    const source = fs.readFileSync(path.join(root, "examples", "Main.wo", "Main.html"), "utf8");
    const tokens = await tokenize("text.html.basic", source, true);
    assertScope(tokens, "webobject", "support.class.component.webobjects");
    assertScope(tokens, "PageTitle", "entity.name.function.element.webobjects");
    assertScope(tokens, "wo:WOString", "support.class.component.webobjects");
    assertScope(tokens, "$session.user.name", "variable.other.property.binding.webobjects");
    assertScope(tokens, "$false", "constant.language.binding.webobjects");
    assertScope(tokens, "$rowClass", "variable.other.property.binding.webobjects");
    assertScope(tokens, "^parentTitle", "variable.language.parent-binding.webobjects");
    const plain = tokens.find((token) => token.text === "h1" || token.text.includes("h1"));
    assert.ok(plain, "ordinary HTML tags should still tokenize");
    assert.ok(
      !plain.scopes.some((scope) => scope.includes("webobjects")),
      "ordinary HTML tags should keep HTML scopes",
    );
  });

  test("registers wod, woo, and woapi languages", async () => {
    const languages = await vscode.languages.getLanguages();
    assert.ok(languages.includes("wod"));
    assert.ok(languages.includes("woo"));
    assert.ok(languages.includes("woapi"));
  });
});
