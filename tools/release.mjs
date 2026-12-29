// Publishes dist/ as a GitHub release, which installed copies then update to. Run package.mjs and push first.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const run = (program, ...args) => execFileSync(program, args, { cwd: root, encoding: "utf8" }).trim();
const { version } = JSON.parse(readFileSync(root + "tauri.conf.json", "utf8"));
const file = `dist/Javelin-EQ-${version}-Windows-x64.exe`, manifest = JSON.parse(readFileSync(root + "dist/update.json", "utf8"));
const sha256 = createHash("sha256").update(readFileSync(root + file)).digest("hex");
if (manifest.version !== version || manifest.sha256 !== sha256) throw Error("Run node tools/package.mjs first.");
if (run("git", "status", "--porcelain")) throw Error("Commit the changes first.");
const commit = run("git", "rev-parse", "HEAD");
if (run("git", "ls-remote", "origin", "refs/heads/main").split(/\s/)[0] !== commit) throw Error("Push main first.");
console.log(run("gh", "release", "create", "v" + version, file, "dist/update.json", "--repo", "sberkcirit/javelin-eq", "--target", commit,
  "--latest", "--title", "Javelin EQ " + version, "--notes", `Windows x64 installer. Needs [Equalizer APO](https://sourceforge.net/projects/equalizerapo/).\n\nSHA-256: \`${sha256}\``));
