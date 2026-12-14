import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

const npmRoot = "/usr/local/lib/node_modules/npm";
const npmRequire = createRequire(join(npmRoot, "package.json"));
const appRequire = createRequire("/app/package.json");
const semver = npmRequire("semver");
const versions = {};
const minimumVersions = {
  "ip-address": "10.7.4",
  undici: "6.29.1",
  glob: "14.0.6",
  minimatch: "11.0.8",
  "source-map-js": "1.2.2",
};
for (const [name, minimum] of Object.entries(minimumVersions)) {
  const load = name === "source-map-js" ? appRequire : npmRequire;
  versions[name] = load(`${name}/package.json`).version;
  assert(semver.gte(versions[name], minimum), `${name} ${versions[name]} is below ${minimum}`);
}
// npm loads tar through a private adapter. Check the implementation behind it.
versions.tar = npmRequire("/opt/npm-security-fix/node_modules/tar/package.json").version;
assert(semver.gte(versions.tar, "8.0.2"), `tar ${versions.tar} is below 8.0.2`);
assert.equal(createRequire(npmRequire.resolve("glob"))("minimatch/package.json").version, versions.minimatch);
const alpineMinimums = {
  busybox: "1.37.0-r32",
  "busybox-binsh": "1.37.0-r32",
  ssl_client: "1.37.0-r32",
  libcrypto3: "3.5.10-r0",
  libssl3: "3.5.10-r0",
  zlib: "1.4-r0",
};
const path = "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin";
const packages = readFileSync("/lib/apk/db/installed", "utf8").split("\n\n");
for (const [name, minimum] of Object.entries(alpineMinimums)) {
  const entry = packages.find((item) => item.match(/^P:(.+)$/m)?.[1] === name);
  versions[name] = entry?.match(/^V:(.+)$/m)?.[1];
  assert(versions[name], `Installed ${name} package missing`);
  const comparison = execFileSync("apk", ["version", "-t", versions[name], minimum], {
    env: { PATH: path }, encoding: "utf8", timeout: 10000,
  }).trim();
  assert(["=", ">"].includes(comparison), `${name} ${versions[name]} is below ${minimum}`);
}

const scratch = mkdtempSync(join(tmpdir(), "9router-runtime-security-"));
try {
  const fixture = join(scratch, "fixture");
  const consumer = join(scratch, "consumer");
  const home = join(scratch, "home");
  for (const directory of [fixture, consumer, home]) mkdirSync(directory);
  const env = {
    PATH: path, HOME: home, TMPDIR: scratch,
    NPM_CONFIG_CACHE: join(scratch, "cache"),
    NPM_CONFIG_USERCONFIG: join(scratch, "npmrc"),
    NPM_CONFIG_GLOBALCONFIG: join(scratch, "global-npmrc"),
  };
  const npm = (cwd, args) => execFileSync(process.execPath, [join(npmRoot, "bin/npm-cli.js"), ...args], {
    cwd, env, encoding: "utf8", timeout: 60000, maxBuffer: 1024 * 1024,
  });
  const name = "9router-runtime-security-fixture";
  writeFileSync(join(fixture, "package.json"), JSON.stringify({ name, version: "1.0.0", private: true, files: ["*.txt"] }));
  writeFileSync(join(fixture, "keep.txt"), "fixture content\n");
  writeFileSync(join(fixture, "exclude.log"), "excluded\n");
  assert(npmRequire("minimatch").minimatch("keep.txt", "*.txt"));
  assert(!npmRequire("minimatch").minimatch("exclude.log", "*.txt"));
  assert.deepEqual(npmRequire("glob").globSync("*.txt", { cwd: fixture }), ["keep.txt"]);
  const [packed] = JSON.parse(npm(fixture, ["pack", "--offline", "--ignore-scripts", "--json", "--no-audit", "--no-fund"]));
  assert(packed.files.some((file) => file.path === "keep.txt"));
  assert(!packed.files.some((file) => file.path === "exclude.log"));
  writeFileSync(join(consumer, "package.json"), JSON.stringify({ name: "runtime-security-consumer", version: "1.0.0", private: true }));
  npm(consumer, ["install", join(fixture, packed.filename), "--offline", "--ignore-scripts", "--no-audit", "--no-fund", "--package-lock=false"]);
  const installed = join(consumer, "node_modules", name);
  assert.equal(readFileSync(join(installed, "keep.txt"), "utf8"), "fixture content\n");
  assert.equal(JSON.parse(readFileSync(join(installed, "package.json"), "utf8")).version, "1.0.0");
  assert(!existsSync(join(installed, "exclude.log")));
  writeFileSync(join(fixture, "keep.txt"), "updated content\n");
  const diff = npm(consumer, ["diff", "--offline", "--no-color", `--diff=${installed}`, `--diff=${fixture}`]);
  assert(diff.includes("-fixture content") && diff.includes("+updated content"), "npm diff lost archive contents");
  console.log(`Runtime security smoke passed: ${JSON.stringify(versions)}`);
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
