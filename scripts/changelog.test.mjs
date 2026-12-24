// node --test scripts/
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  coAuthorsOf,
  comingVersion,
  entryOf,
  everyone,
  markdown,
  personOf,
  previousVersion,
} from "./changelog.mjs";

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
test("people are credited, bots and AI agents are not, and no address gets out", () => {
  const github = "users.noreply.github.com";
  assert.deepEqual(personOf("Ann", `12+ann-b@${github}`), { login: "ann-b" });
  assert.deepEqual(personOf("Ann", `ann@${github}`), { login: "ann" });
  assert.deepEqual(personOf("Bo Li", "bo@example.com"), { name: "Bo Li" });
  assert.equal(
    personOf("dependabot[bot]", `1+dependabot[bot]@${github}`),
    null,
  );
  assert.equal(personOf("Copilot", `1+Copilot@${github}`), null);
  assert.deepEqual(
    coAuthorsOf([
      "Claude <noreply@anthropic.com>",
      `Cy <3+cy@${github}>`,
      "nonsense",
      "",
    ]),
    [{ login: "cy" }],
  );
});
test("everyone is listed once, by name, whatever the case of a login", () => {
  assert.deepEqual(
    everyone([{ login: "cy" }, { name: "Bo Li" }, { login: "Cy" }]),
    [{ name: "Bo Li" }, { login: "Cy" }],
  );
});
test("every change names its maker and everyone is thanked once", () => {
  const ann = { login: "ann" };
  const text = markdown({
    version: "0.2.0",
    previous: "0.1.0",
    items: [
      { kind: "new", text: "Stories", pr: 1, by: ann },
      { kind: "fixed", text: "Sound", by: { name: "Bo @all *Li*" } },
    ],
    people: [{ login: "cy" }, ann, { login: "Ann" }],
  });
  assert.ok(text.includes("- Stories (#1) by @ann\n"));
  assert.ok(text.includes("- Sound by Bo @<!-- -->all \\*Li\\*\n"));
  assert.match(text, /### Thank you\n\nThanks to @ann and @cy for/i);
  assert.ok(
    !markdown({ version: "0.1.1", previous: "0.1.0", items: [] }).includes(
      "Thank",
    ),
  );
});
test("a page that is live before its release gets the version that is coming", () => {
  const times = new Map([
    ["v0.2.0-beta.109", 0],
    ["v0.3.0-beta.101", 1000],
    ["v0.3.0-beta.102", 2000],
  ]);
  const coming = (now, ...titles) =>
    comingVersion([...times.keys()], times, now, () => titles);
  assert.equal(coming(3000, "docs: more", ""), "0.3.0-beta.102");
  assert.equal(coming(3000, "feat: more (#1)"), "0.3.0-beta.103");
  assert.equal(coming(1000 + 24 * 3600, "feat: more"), "0.4.0-beta.101");
  assert.equal(coming(1000 + 24 * 3600, "fix: less"), "0.3.1-beta.101");
});
