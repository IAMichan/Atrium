// node --test scripts/
import assert from "node:assert/strict";
import { test } from "node:test";
import { entryOf, markdown, previousVersion } from "./changelog.mjs";

test("a title becomes a line that people can read", () => {
  assert.deepEqual(
    entryOf("feat(app): quiet network logos in one colour (#23)"),
    {
      kind: "new",
      text: "Quiet network logos in one colour",
      pr: 23,
    },
  );
  assert.deepEqual(entryOf("fix: find updates again"), {
    kind: "fixed",
    text: "Find updates again",
  });
  assert.equal(entryOf("perf!: start faster (#10)").kind, "faster");
});
test("work behind the scenes is left out", () => {
  for (const title of [
    "docs: more badges (#26)",
    "ci: only run what is needed (#29)",
    "build(deps-dev): bump vite (#5)",
    "fix(ci): quote it",
    "Merge branch main",
    "constructor: x",
    "",
  ])
    assert.equal(entryOf(title), null, title);
});
test("a beta follows the version before it, a stable release the stable one before it", () => {
  const versions = ["0.1.0", "0.2.0-beta.9", "0.2.0-beta.10", "0.1.0-beta.3"];
  assert.equal(previousVersion("0.2.0-beta.11", versions), "0.2.0-beta.10");
  assert.equal(previousVersion("0.2.0-beta.10", versions), "0.2.0-beta.9");
  assert.equal(previousVersion("0.2.0-beta.1", versions), "0.1.0");
  assert.equal(previousVersion("0.2.0", versions), "0.1.0");
  assert.equal(previousVersion("0.1.0", versions), null);
});
test("the release text is grouped and cannot mention or inject anything", () => {
  const text = markdown({
    version: "0.2.0",
    previous: "0.1.0",
    items: [
      { kind: "fixed", text: "Thanks @someone <img src=x>", pr: 2 },
      { kind: "new", text: "Stories", pr: 1 },
    ],
  });
  assert.ok(
    text.indexOf("### New\n\n- Stories (#1)") < text.indexOf("### Fixed"),
  );
  assert.ok(
    !text.includes("@someone") &&
      !text.includes("<img") &&
      !text.includes("### Faster"),
  );
  assert.ok(text.includes("/compare/v0.1.0...v0.2.0)"));
  assert.match(
    markdown({ version: "0.1.1", previous: "0.1.0", items: [] }),
    /behind the scenes/,
  );
});
