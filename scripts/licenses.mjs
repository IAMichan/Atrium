// Writes THIRD-PARTY-LICENSES.txt: the licence texts of everything that comes with Atrium. The
// installers and the downloads of the core have it in them. Run it when a dependency is new, and look
// whether its licence fits AGPL-3.0-only; the main ones are also in NOTICE.
//   npm --prefix app ci && node scripts/licenses.mjs
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const core = join(root, "core");
const FILE = join(root, "THIRD-PARTY-LICENSES.txt");
const LINE = "=".repeat(80);
/** LICENSE.exceptions gives rights to others, not to Atrium; see NOTICE. */
const LICENCE = /^(licen[cs]e|copying|notice|patents)(?!.*\.(exceptions|go)$)/i;

/** The packages that the app has at run time. Optional ones are for Node, and no part of what is built. */
export const appPackages = (lock) => [
  ...new Set(
    Object.entries(lock.packages)
      .filter(([path, { dev, optional }]) => path && !dev && !optional && !path.includes("node_modules/@types/"))
      .map(([path]) => path.replace(/.*node_modules\//, "")),
  ),
];

/** The modules in go.mod, also the ones that only a build with Signal uses. */
export const coreModules = (goMod) =>
  [...goMod.matchAll(/^\t([^\s]+) v\S+/gm)].map(([, name]) => name);

/** The names above every text. */
export const namesIn = (text) =>
  new Set(
    text
      .split(`${LINE}\n`)
      .filter((_, i) => i % 2 === 1)
      .flatMap((names) => names.trim().split("\n")),
  );

const texts = new Map();
function add(name, text) {
  const clean = text.replaceAll("\r", "").replace(/[ \t\f]+$/gm, "").replace(/^\n+|\n+$/g, "");
  const key = clean.replace(/\s+/g, " ");
  if (!texts.has(key)) texts.set(key, { names: new Set(), text: clean });
  texts.get(key).names.add(name);
}

const read = (folder) =>
  readdirSync(folder, { withFileTypes: true })
    .filter((file) => file.isFile() && LICENCE.test(file.name))
    .map((file) => readFileSync(join(folder, file.name), "utf8"));

async function get(repository, ref, file) {
  const url = `https://raw.githubusercontent.com/${repository}/${ref}/${file}`;
  const answer = await fetch(url);
  if (!answer.ok) throw new Error(`${url}: ${answer.status}`);
  return answer.text();
}

const go = (args, env = {}) =>
  execFileSync("go", args, {
    cwd: core,
    encoding: "utf8",
    env: { ...process.env, ...env },
    maxBuffer: 1 << 28,
  }).trim();

async function addApp() {
  const lock = JSON.parse(readFileSync(join(root, "app/package-lock.json"), "utf8"));
  for (const [path, { dev, optional, version }] of Object.entries(lock.packages)) {
    const [name] = path && !dev && !optional ? appPackages({ packages: { [path]: {} } }) : [];
    if (!name) continue;
    const folder = join(root, "app", path);
    const found = read(folder);
    if (name === "onnxruntime-node" || name === "onnxruntime-web") {
      // One library, which has the code of many others in it.
      for (const file of ["LICENSE", "ThirdPartyNotices.txt"])
        found.push(await get("microsoft/onnxruntime", `v${version}`, file));
    } else if (name === "onnxruntime-common") {
      found.push(await get("microsoft/onnxruntime", `v${version}`, "LICENSE"));
    }
    if (!found.length) {
      const { license, author } = JSON.parse(readFileSync(join(folder, "package.json"), "utf8"));
      const by = author?.name ?? author ?? "its authors";
      found.push(`Licence: ${license}. By ${by}. The package itself has no licence text.`);
    }
    for (const text of found) add(name, text);
  }
}

async function addCore() {
  go(["mod", "download"]);
  const goLicence = readFileSync(join(go(["env", "GOROOT"]), "LICENSE"), "utf8");
  add("Go", goLicence);

  const folders = new Map();
  const seen = (name, folder) => folders.set(name, (folders.get(name) ?? new Set()).add(folder));
  const modules = coreModules(readFileSync(join(core, "go.mod"), "utf8"));
  for (const line of go(["list", "-m", "-f", "{{.Path}}|{{.Dir}}", ...modules]).split("\n"))
    seen(...line.split("|"));
  // Some modules have the code of others in them, with its licence next to it.
  const format = "{{with .Module}}{{if not .Main}}{{.Path}}|{{.Dir}}|{{$.Dir}}{{end}}{{end}}";
  for (const env of [
    { GOOS: "windows", CGO_ENABLED: "0" },
    { GOOS: "darwin", CGO_ENABLED: "0" },
    { GOOS: "linux", CGO_ENABLED: "0" },
    { GOOS: "linux", CGO_ENABLED: "1", GOFLAGS: "-tags=signal,goolm" },
  ]) {
    for (const line of go(["list", "-e", "-deps", "-f", format, "./cmd/..."], env).split("\n")) {
      const [name, top, folder] = line.split("|");
      if (!folder) continue;
      for (let at = folder; at.length >= top.length; at = dirname(at)) seen(name, at);
    }
  }
  for (const [name, all] of folders) {
    // Our own code, around gen2brain/webp.
    if (name === "go.mau.fi/webp") {
      add(name, "Part of Atrium (core/third_party/webp), under the licence of Atrium.");
      continue;
    }
    const found = [...all].flatMap(read);
    // A copy of a part of Go, which left the file out.
    if (name === "github.com/beeper/poly1305") found.push(goLicence);
    if (!found.length) {
      // Above the code instead of in a file.
      const [folder] = all;
      const source = readdirSync(folder)
        .filter((file) => file.endsWith(".go"))
        .map((file) => /^(\/\/.*\n|\n)+/.exec(readFileSync(join(folder, file), "utf8"))?.[0] ?? "")
        .find((text) => /copyright/i.test(text));
      if (!source) throw new Error(`No licence found for ${name}`);
      found.push(source.replace(/^\/\/ ?/gm, ""));
    }
    for (const text of found) add(name, text);
  }
  for (const file of ["COPYING", "PATENTS"])
    add("libwebp", await get("webmproject/libwebp", "main", file));

  const signal = go(["list", "-m", "-f", "{{.Dir}}", "go.mau.fi/mautrix-signal"]);
  const file = readFileSync(join(signal, "pkg/libsignalgo/signalversion/version.go"), "utf8");
  const [, tag] = /Version = "(v[\d.]+)"/.exec(file);
  add("libsignal", await get("signalapp/libsignal", tag, "LICENSE"));
  const rust = await get("signalapp/libsignal", tag, "acknowledgments/acknowledgments-desktop.md");
  for (const [, names, text] of rust.matchAll(/^## (.+)\n+```\n([\s\S]*?)\n```$/gm))
    for (const name of names.split(", ")) add(`${name.split(" ")[0]} (Rust, in libsignal)`, text);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!existsSync(join(root, "app/node_modules"))) throw new Error("First run npm --prefix app ci");
  await addApp();
  await addCore();
  const parts = [...texts.values()]
    .map(({ names, text }) => ({ names: [...names].sort().join("\n"), text }))
    .sort((a, b) => (a.names + a.text < b.names + b.text ? -1 : 1))
    .map(({ names, text }) => `${LINE}\n${names}\n${LINE}\n\n${text}\n\n`);
  writeFileSync(
    FILE,
    `The licences of the software that Atrium includes. Every text stands below the names of what it is
for. NOTICE says what the main parts are for. Electron has its own files with licences next to it.
Made by scripts/licenses.mjs.

${parts.join("")}`.replace(/\n+$/, "\n"),
  );
  console.log(`${FILE}: ${parts.length} texts for ${namesIn(readFileSync(FILE, "utf8")).size} names`);
}
