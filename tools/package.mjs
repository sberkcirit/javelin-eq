// Builds the Windows installer and the update manifest into dist/. Nothing is uploaded.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
execFileSync("npx --yes @tauri-apps/cli@2 build --config tauri.bundle.conf.json -- --locked", { cwd: root, stdio: "inherit", shell: true });
const { version, productName } = JSON.parse(readFileSync(root + "tauri.conf.json", "utf8"));
const file = `${root}dist/Javelin-EQ-${version}-Windows-x64.exe`;
mkdirSync(root + "dist", { recursive: true });
cpSync(`${root}target/release/bundle/nsis/${productName}_${version}_x64-setup.exe`, file);
const bytes = readFileSync(file), sha256 = createHash("sha256").update(bytes).digest("hex");
writeFileSync(root + "dist/update.json", JSON.stringify({ schema: 1, version, size: bytes.length, sha256 }, null, 2) + "\n");
console.log(file, sha256);
