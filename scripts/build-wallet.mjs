// Bundles wallet/src/main.js and inlines it into wallet/template.html -> dist/wallet.html (one file, no network loads).
import { build } from "esbuild";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
const BJ = JSON.parse(readFileSync("site/brand.json", "utf8")), BRAND = BJ.name;
const SERVICE = process.env.SHARED_URL || `https://${BJ.domain}`; // Pro / Team services when the wallet runs from a downloaded file
const r = await build({ entryPoints: ["wallet/src/main.js"], define: { __BRAND__: JSON.stringify(BRAND), __SERVICE__: JSON.stringify(SERVICE) }, bundle: true, minify: true, format: "iife", platform: "browser", target: "es2022", write: false, legalComments: "none" });
const js = r.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
// CSP: only this exact inline script may run (no 'unsafe-inline' for scripts)
const sha = createHash("sha256").update(js).digest("base64");
const html = readFileSync("wallet/template.html", "utf8").replace("script-src 'unsafe-inline'", `script-src 'sha256-${sha}'`).replace("<title>Wallet</title>", `<title>${BRAND} wallet</title>`).replace("/*BUNDLE*/", () => js);
mkdirSync("dist", { recursive: true });
writeFileSync("dist/wallet.html", html);
console.log("dist/wallet.html", (html.length / 1024).toFixed(0), "KB sha256", createHash("sha256").update(html).digest("hex"));
