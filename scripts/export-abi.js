// Writes wallet/src/contracts.json (ABIs + bytecode) from the compiled artifacts.
const fs = require("node:fs"), path = require("node:path");
const pick = (n) => { const f = require(path.join(__dirname, "..", "artifacts", "contracts", `${n}.sol`, `${n}.json`)); return { abi: f.abi, bytecode: f.bytecode }; };
const out = { PQKeyStore: pick("PQKeyStore"), PQVerifier: pick("PQVerifier"), PQVaultFactory: pick("PQVaultFactory"), PQVault: { abi: pick("PQVault").abi } };
const dep = {}; for (const f of fs.readdirSync(path.join(__dirname, "..", "deployments")).filter((f) => f.endsWith(".json") && f !== "31337.json")) { const d = require(path.join(__dirname, "..", "deployments", f)); dep[d.chainId] = d; }
out.deployments = dep;
fs.writeFileSync(path.join(__dirname, "..", "wallet", "src", "contracts.json"), JSON.stringify(out));
console.log("contracts.json written; deployments for chains:", Object.keys(dep).join(", ") || "none");
