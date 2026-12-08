// Bundles the web server (site, downloads, shared key, Pro/Team plans) into one file with its libraries,
// so the VPS needs only Node: build-server/server/index.mjs. ROOT stays one folder up, as in the repo.
import { build } from "esbuild";
await build({ entryPoints: ["server/index.mjs"], outfile: "build-server/server/index.mjs", bundle: true, platform: "node", format: "esm", target: "node20", legalComments: "none",
  banner: { js: `import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);` } });
console.log("build-server/server/index.mjs");
