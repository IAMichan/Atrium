// Writes what changed in a version, from the titles of the merged pull requests.
//   node scripts/changelog.mjs markdown <version> [commit]   for the release on GitHub
//   node scripts/changelog.mjs json <version> [commit]       for "What's new" in the app
// Needs the whole history with its tags. Titles follow Conventional Commits; only what people
// notice is listed: feat, fix and perf.
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { compareVersions } from "./next-version.mjs";

const REPO = "https://github.com/IAMichan/atrium";
const KINDS = { feat: "new", fix: "fixed", perf: "faster" };
const HEADINGS = { new: "New", fixed: "Fixed", faster: "Faster" };
/** Work on the project itself, whatever its type says. */
const INSIDE = /^(ci|deps|deps-dev|docs|test|tests|build|release)$/;
/** The app shows this many versions; GitHub has them all. */
const SHOWN = 10;

/** One title as a line of the changelog, or null when people do not notice it. */
export function entryOf(title) {
  const match = /^([a-z]+)(?:\(([^)]*)\))?!?: +(.+?)(?: \(#(\d+)\))?$/.exec(
    title.trim(),
  );
  if (!match) return null;
  const [, type, scope = "", text, pr] = match;
  if (!Object.hasOwn(KINDS, type) || INSIDE.test(scope)) return null;
  const line = text[0].toUpperCase() + text.slice(1);
  return { kind: KINDS[type], text: line, ...(pr ? { pr: Number(pr) } : {}) };
}

/**
 * The version that `version` is compared with: a beta with the version before it, a stable release
 * with the stable release before it, so its list holds everything of its betas.
 */
export function previousVersion(version, versions) {
  return (
    versions
      .filter(
        (v) =>
          compareVersions(v, version) < 0 &&
          (version.includes("-") || !v.includes("-")),
      )
      .sort(compareVersions)
      .at(-1) ?? null
  );
}

/** Titles come from anyone who opens a pull request: no HTML, and nobody gets a mention. */
const plain = (text) =>
  text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/@(?=\w)/g, "@<!-- -->");

export function markdown({ items, version, previous }) {
  const parts = Object.entries(HEADINGS).flatMap(([kind, heading]) => {
    const lines = items.filter((i) => i.kind === kind);
    if (!lines.length) return [];
    const list = lines.map(
      (i) => `- ${plain(i.text)}${i.pr ? ` (#${i.pr})` : ""}`,
    );
    return [`### ${heading}\n\n${list.join("\n")}`];
  });
  if (!parts.length)
    parts.push("Only work behind the scenes, nothing you will notice.");
  const all = previous
    ? `${REPO}/compare/v${previous}...v${version}`
    : `${REPO}/commits/v${version}`;
  return `## What's new\n\n${parts.join("\n\n")}\n\n[Every change](${all})\n`;
}

function history(version, commit) {
  const git = (...args) =>
    execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 28 });
  const versions = git("tag", "--merged", commit, "--list", "v*")
    .split("\n")
    .filter((t) => /^v\d+\.\d+\.\d+(-beta\.\d+)?$/.test(t))
    .map((t) => t.slice(1))
    .filter((v) => compareVersions(v, version) < 0);
  return {
    versions,
    /** `at` is the commit of the version: its tag, or the commit that is being released. */
    read(wanted, at) {
      const previous = previousVersion(wanted, versions);
      const range = previous ? `v${previous}..${at}` : at;
      const titles = git("log", "--first-parent", "--format=%s", range).split(
        "\n",
      );
      return {
        version: wanted,
        previous,
        date: git("log", "-1", "--format=%cs", at).trim(),
        items: titles.map(entryOf).filter(Boolean),
      };
    },
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [form, version, commit = "HEAD"] = process.argv.slice(2);
  if (!["markdown", "json"].includes(form) || !version) {
    console.error("usage: changelog.mjs <markdown|json> <version> [commit]");
    process.exit(2);
  }
  const { versions, read } = history(version, commit);
  if (form === "markdown")
    process.stdout.write(markdown(read(version, commit)));
  else {
    // A stable version already holds its betas, so next to it only stable ones are listed.
    const older = versions
      .filter((v) => version.includes("-") === v.includes("-"))
      .sort(compareVersions)
      .reverse();
    const list = [
      read(version, commit),
      ...older.slice(0, SHOWN - 1).map((v) => read(v, `v${v}`)),
    ];
    const shown = list.map(({ version, date, items }) => ({
      version,
      date,
      items,
    }));
    process.stdout.write(`${JSON.stringify(shown, null, 2)}\n`);
  }
}
