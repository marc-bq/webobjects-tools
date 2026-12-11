import * as path from "path";
import Mocha from "mocha";

export function run(): Promise<void> {
  const mocha = new Mocha({
    ui: "tdd",
    color: true,
    timeout: 20000,
  });

  mocha.addFile(path.resolve(__dirname, "extension.test.js"));
  mocha.addFile(path.resolve(__dirname, "grammar.test.js"));
  mocha.addFile(path.resolve(__dirname, "layout.test.js"));

  return new Promise((resolve, reject) => {
    try {
      mocha.run((failures) => {
        if (failures > 0) {
          reject(new Error(`${failures} tests failed.`));
        } else {
          resolve();
        }
      });
    } catch (error) {
      reject(error);
    }
  });
}
