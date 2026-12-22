// Picks the version of the next release from the tags that exist.
//   node scripts/next-version.mjs <patch|minor|major> [--auto] < tags.txt
//   node scripts/next-version.mjs v0.2.0-beta.3 < tags.txt
// Prints beta=0.2.0-beta.1 for $GITHUB_OUTPUT. With --auto it never goes below a beta that is
// already out, because whoever runs that beta would not get the new one.
//   node scripts/next-version.mjs promote < tags.txt
// Prints beta= and stable= of the newest beta that has no stable release yet, or nothing.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const STABLE = /^v(\d+)\.(\d+)\.(\d+)$/;
const BETA = /^v(\d+)\.(\d+)\.(\d+)-beta\.([1-9]\d*)$/;

const read = (pattern, tags) =>
  tags
    .map((t) => pattern.exec(t))
    .filter(Boolean)
    .map((m) => m.slice(1).map(Number))
    .sort((a, b) => compare(b, a));

function compare(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    if (a[i] !== b[i]) return (a[i] ?? 0) - (b[i] ?? 0);
  }
  return 0;
}

/** Orders versions such as 0.2.0-beta.3 and 0.2.0; a stable version comes after its betas. */
export function compareVersions(a, b) {
  const numbers = (version) => {
    const [base, beta] = version.split("-beta.");
    return [...base.split(".").map(Number), beta ? Number(beta) : Infinity];
  };
  return compare(numbers(a), numbers(b));
}

/** The newest beta that is newer than every stable release, as numbers. */
function openBeta(tags) {
  const [beta] = read(BETA, tags);
  const [released] = read(STABLE, tags);
  return beta && (!released || compare(beta.slice(0, 3), released) > 0)
    ? beta
    : null;
}

export function newestBeta(tags) {
  const beta = openBeta(tags);
  if (!beta) return null;
  const stable = beta.slice(0, 3).join(".");
  return { beta: `${stable}-beta.${beta[3]}`, stable };
}

export function nextBeta(want, tags, auto = false) {
  const pushed = BETA.exec(want);
  if (pushed) {
    const stable = pushed.slice(1, 4).join(".");
    if (tags.includes(`v${stable}`))
      throw new Error(`v${stable} is already released`);
    return want.slice(1);
  }
  if (!["patch", "minor", "major"].includes(want))
    throw new Error(`Not a version or a step: ${want}`);
  const [released] = read(STABLE, tags);
  let next = [0, 1, 0];
  if (released) {
    const [major, minor, patch] = released;
    next = {
      patch: [major, minor, patch + 1],
      minor: [major, minor + 1, 0],
      major: [major + 1, 0, 0],
    }[want];
  }
  const open = openBeta(tags)?.slice(0, 3);
  if (auto && open && compare(open, next) > 0) next = open;
  const last = read(BETA, tags).find((b) => compare(b.slice(0, 3), next) === 0);
  return `${next.join(".")}-beta.${(last?.[3] ?? 0) + 1}`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const tags = readFileSync(0, "utf8").split(/\s+/).filter(Boolean);
  const [want = "", flag] = process.argv.slice(2);
  if (want === "promote") {
    const found = newestBeta(tags);
    if (found) console.log(`beta=${found.beta}\nstable=${found.stable}`);
  } else console.log(`beta=${nextBeta(want, tags, flag === "--auto")}`);
}
