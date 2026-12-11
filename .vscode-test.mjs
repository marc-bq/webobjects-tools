import { existsSync, mkdirSync, writeFileSync } from "fs";
import { resolve } from "path";
import { defineConfig } from "@vscode/test-cli";

// Run the tests in Cursor. Set WOLIPS_TEST_EDITOR to another editor binary to override it.
const editor = process.env.WOLIPS_TEST_EDITOR ?? "/Applications/Cursor.app/Contents/MacOS/Cursor";
const useInstallation = existsSync(editor) ? { fromPath: editor } : undefined;

// The screenshots run in their own profile, with a fixed window size.
const screensData = resolve(".vscode-test/screens-data");
mkdirSync(resolve(screensData, "User/globalStorage"), { recursive: true });
writeFileSync(
  resolve(screensData, "User/globalStorage/storage.json"),
  JSON.stringify({
    windowsState: {
      lastActiveWindow: { uiState: { mode: 1, x: 40, y: 40, width: 1600, height: 1000 } },
      openedWindows: [],
    },
  }),
);

export default defineConfig([
  {
    label: "tests",
    files: "out/test/**/*.test.js",
    workspaceFolder: "./src/test/fixtures",
    useInstallation,
    mocha: {
      ui: "tdd",
      timeout: 20000,
    },
  },
  {
    label: "screenshots",
    files: "out/test/screenshots/*.shot.js",
    workspaceFolder: "./examples/DemoApp",
    // A clean, downloaded VS Code: Cursor opens on a login screen in a fresh profile.
    version: process.env.WOLIPS_SCREENSHOT_VSCODE ?? "1.105.1",
    launchArgs: [`--user-data-dir=${screensData}`],
    mocha: {
      ui: "tdd",
      timeout: 180000,
    },
  },
]);
