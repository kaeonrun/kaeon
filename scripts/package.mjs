// Builds everything users download into release/:
//   <cli>-windows.zip, <cli>-macos.zip, <cli>-linux.tar.gz   the wallet (one HTML file) per system
//   <cli>-agent-windows-x64.exe, -linux-x64, -linux-arm64     the terminal agent as a Node single executable
//   <cli>-agent.tgz                                           the agent as an npm package (used on macOS)
//   SHA256SUMS, manifest.json, install.sh, install.ps1
// Node runtimes for the Linux binaries come from nodejs.org (same version as this Node) and are cached in build-cache/.
import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync, rmSync, statSync, chmodSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { gzipSync, gunzipSync, crc32 } from "node:zlib";
import { build } from "esbuild";

const B = JSON.parse(readFileSync("site/brand.json", "utf8"));
const CLI = B.cli, NAME = B.name, NODE_V = process.version; // e.g. v24.18.0
const SHARED = process.env.SHARED_URL || `https://${B.domain}`;
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: "inherit", shell: process.platform === "win32", ...opts });
rmSync("release", { recursive: true, force: true }); mkdirSync("release", { recursive: true }); mkdirSync("build-cache", { recursive: true });

// ---------------------------------------------------------------- wallet
run("node", ["scripts/export-abi.js"]); run("node", ["scripts/build-wallet.mjs"]);
const walletHtml = readFileSync("dist/wallet.html");
function zip(entries) { // stored (no compression) zip; enough for one HTML file and a readme
  const parts = [], central = []; let off = 0;
  for (const [name, data] of entries) {
    const n = Buffer.from(name), crc = crc32(data) >>> 0, h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0, 6); h.writeUInt16LE(0, 8); h.writeUInt32LE(0, 10);
    h.writeUInt32LE(crc, 14); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(n.length, 26); h.writeUInt16LE(0, 28);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt32LE(0, 8); c.writeUInt32LE(0, 12);
    c.writeUInt32LE(crc, 16); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(0, 30); c.writeUInt32LE(0, 34); c.writeUInt32LE(0o644 << 16, 38); c.writeUInt32LE(off, 42);
    parts.push(h, n, data); central.push(c, n); off += 30 + n.length + data.length;
  }
  const cd = Buffer.concat(central), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(entries.length, 8); e.writeUInt16LE(entries.length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cd, e]);
}
function tarGz(entries) {
  const blocks = [];
  for (const [name, data, mode = 0o644] of entries) {
    const h = Buffer.alloc(512); h.write(name, 0); h.write(mode.toString(8).padStart(7, "0") + "\0", 100); h.write("0000000\0", 108); h.write("0000000\0", 116);
    h.write(data.length.toString(8).padStart(11, "0") + "\0", 124); h.write(Math.floor(Date.now() / 1000).toString(8).padStart(11, "0") + "\0", 136); h.write("        ", 148); h.write("0", 156); h.write("ustar\u000000", 257);
    let sum = 0; for (const b of h) sum += b; h.write(sum.toString(8).padStart(6, "0") + "\0 ", 148);
    blocks.push(h, data, Buffer.alloc((512 - (data.length % 512)) % 512));
  }
  return gzipSync(Buffer.concat([...blocks, Buffer.alloc(1024)]));
}
const readme = (how) => Buffer.from(`${NAME} wallet\n\n${how}\n\nThe wallet makes your ML-DSA-65 key on this computer, keeps it encrypted with your password and talks only to Robinhood Chain.\nSave the backup file it offers somewhere other than this computer.\n`);
writeFileSync(`release/${CLI}-windows.zip`, zip([[`${NAME}.html`, walletHtml], ["README.txt", readme(`Open ${NAME}.html in Chrome or Edge.`)]]));
writeFileSync(`release/${CLI}-macos.zip`, zip([[`${NAME}.html`, walletHtml], ["README.txt", readme(`Move ${NAME}.html to Documents and open it in Chrome.`)]]));
writeFileSync(`release/${CLI}-linux.tar.gz`, tarGz([[`${NAME}.html`, walletHtml], ["README.txt", readme(`Open ${NAME}.html in Chrome or Chromium.`)]]));

// ---------------------------------------------------------------- agent bundle
const define = { __BRAND__: JSON.stringify(NAME), __SHARED_URL__: JSON.stringify(SHARED) };
await build({ entryPoints: ["agent/src/cli.mjs"], bundle: true, platform: "node", format: "cjs", target: "node20", outfile: "build-cache/agent.cjs", define, legalComments: "none" });

// npm package (macOS route)
rmSync("build-cache/npm", { recursive: true, force: true }); mkdirSync("build-cache/npm/bin", { recursive: true });
copyFileSync("build-cache/agent.cjs", "build-cache/npm/bin/cli.cjs");
writeFileSync("build-cache/npm/package.json", JSON.stringify({ name: `${CLI}-agent`, version: "0.1.0", description: `${NAME} terminal agent`, bin: { [CLI]: "bin/cli.cjs" }, engines: { node: ">=20" }, license: "MIT" }, null, 2));
const packed = execFileSync("npm", ["pack", "--silent", "--pack-destination", "../../release"], { cwd: "build-cache/npm", shell: process.platform === "win32" }).toString().trim().split("\n").pop();
copyFileSync(`release/${packed}`, `release/${CLI}-agent.tgz`); rmSync(`release/${packed}`);

// single executables
writeFileSync("build-cache/sea-config.json", JSON.stringify({ main: "build-cache/agent.cjs", output: "build-cache/sea.blob", disableExperimentalSEAWarning: true, useCodeCache: false, useSnapshot: false }));
run(process.execPath, ["--experimental-sea-config", "build-cache/sea-config.json"], { shell: false });
const FUSE = "NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2";
function inject(src, out, extra = []) { copyFileSync(src, out); run("npx", ["postject", out, "NODE_SEA_BLOB", "build-cache/sea.blob", "--sentinel-fuse", FUSE, ...extra], { stdio: "ignore" }); }
async function linuxNode(arch) {
  const cached = `build-cache/node-${NODE_V}-linux-${arch}`;
  if (existsSync(cached)) return cached;
  const url = `https://nodejs.org/dist/${NODE_V}/node-${NODE_V}-linux-${arch}.tar.gz`;
  console.log("fetching", url);
  const tgz = Buffer.from(await (await fetch(url)).arrayBuffer());
  const sums = await (await fetch(`https://nodejs.org/dist/${NODE_V}/SHASUMS256.txt`)).text();
  const want = sums.split("\n").find((l) => l.endsWith(`node-${NODE_V}-linux-${arch}.tar.gz`))?.split(/\s+/)[0];
  if (!want || createHash("sha256").update(tgz).digest("hex") !== want) throw new Error(`checksum mismatch for ${url}`);
  const tar = gunzipSync(tgz); let p = 0;
  while (p < tar.length) { const name = tar.toString("utf8", p, p + 100).replace(/\0.*$/, ""), size = parseInt(tar.toString("utf8", p + 124, p + 136).replace(/\0.*$/, "").trim() || "0", 8);
    if (!name) break; if (name.endsWith("/bin/node")) { writeFileSync(cached, tar.subarray(p + 512, p + 512 + size)); return cached; } p += 512 + Math.ceil(size / 512) * 512; }
  throw new Error("node binary not found in " + url);
}
const exe = `release/${CLI}-agent-windows-x64.exe`;
if (process.platform === "win32") inject(process.execPath, exe);
for (const arch of ["x64", "arm64"]) { const out = `release/${CLI}-agent-linux-${arch}`; inject(await linuxNode(arch), out); try { chmodSync(out, 0o755); } catch { /* windows */ } }

// ---------------------------------------------------------------- installers, checksums, manifest
for (const f of ["install.sh", "install.ps1"]) writeFileSync(`release/${f}`, readFileSync(`scripts/${f}.tpl`, "utf8").replaceAll("__BRAND__", NAME).replaceAll("__CLI__", CLI));
const human = (n) => (n > 1e6 ? `${(n / 1e6).toFixed(0)} MB` : `${Math.round(n / 1e3)} KB`);
const files = [
  [`${CLI}-windows.zip`, "wallet", "Windows"], [`${CLI}-macos.zip`, "wallet", "macOS"], [`${CLI}-linux.tar.gz`, "wallet", "Linux"],
  [`${CLI}-agent-windows-x64.exe`, "agent", "Windows x64", "Tested on Windows 11"], [`${CLI}-agent-linux-x64`, "agent", "Linux x64", "Not yet run on Linux"],
  [`${CLI}-agent-linux-arm64`, "agent", "Linux arm64", "Not yet run on Linux"], [`${CLI}-agent.tgz`, "agent", "macOS (npm, needs Node 20+)", "Bundle tested on Windows"],
].filter(([f]) => existsSync(`release/${f}`)).map(([name, kind, system, tested]) => { const buf = readFileSync(`release/${name}`); return { name, kind, system, tested, size: buf.length, sizeHuman: human(buf.length), sha256: createHash("sha256").update(buf).digest("hex") }; });
writeFileSync("release/SHA256SUMS", files.map((f) => `${f.sha256}  ${f.name}`).join("\n") + "\n");
writeFileSync("release/manifest.json", JSON.stringify({ version: "0.1.0", builtAt: new Date().toISOString(), node: NODE_V, files }, null, 2));
console.table(files.map(({ name, sizeHuman, sha256 }) => ({ name, size: sizeHuman, sha256: sha256.slice(0, 16) + "…" })));
