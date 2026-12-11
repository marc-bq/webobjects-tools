import { existsSync } from "fs";
import { defineConfig } from "@vscode/test-cli";

// Run the tests in Cursor. Set WOLIPS_TEST_EDITOR to another editor binary to override it.
const editor = process.env.WOLIPS_TEST_EDITOR ?? "/Applications/Cursor.app/Contents/MacOS/Cursor";

export default defineConfig({
  files: "out/test/**/*.test.js",
  workspaceFolder: "./src/test/fixtures",
  useInstallation: existsSync(editor) ? { fromPath: editor } : undefined,
  mocha: {
    ui: "tdd",
    timeout: 20000,
  },
});
