// node --test scripts/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { appPackages, coreModules, namesIn } from "./licenses.mjs";

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8").replaceAll("\r", "");
const names = namesIn(read("THIRD-PARTY-LICENSES.txt"));
const missing = (used) => used.filter((name) => !names.has(name));
const HELP = "Is the licence fine with AGPL-3.0-only? Then run: node scripts/licenses.mjs";

test("the licence of every package in the app comes with Atrium", () => {
  const used = appPackages(JSON.parse(read("app/package-lock.json")));
  assert.ok(used.includes("react") && !used.includes("eslint"));
  assert.deepEqual(missing(used), [], HELP);
});
test("the licence of every module in the core comes with Atrium", () => {
  const used = coreModules(read("core/go.mod"));
  assert.ok(used.includes("go.mau.fi/whatsmeow") && used.includes("modernc.org/libc"));
  assert.deepEqual(missing(used), [], HELP);
});
test("the installers and the downloads of the core have the texts in them", () => {
  for (const file of ["LICENSE", "NOTICE", "THIRD-PARTY-LICENSES.txt"]) {
    assert.match(read("app/electron-builder.yml"), new RegExp(`from: \\.\\./${file}\n`));
    assert.match(read(".github/workflows/build.yml"), new RegExp(`cp .*\\.\\./${file} .*"\\$out/"`));
  }
});
