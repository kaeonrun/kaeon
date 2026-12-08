// Local deploy page: deploy the Kaeon contracts from a browser wallet (OKX, MetaMask, Rabby).
// The private key never leaves the wallet. Run:  node scripts/deploy-ui.mjs   then open http://127.0.0.1:8310
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const art = (name) => { const f = fs.readFileSync(path.join(ROOT, "artifacts/contracts", `${name}.sol`, `${name}.json`), "utf8"); const a = JSON.parse(f); return { abi: a.abi, bytecode: a.bytecode }; };
const ARTS = { PQKeyStore: art("PQKeyStore"), PQVerifier: art("PQVerifier"), PQVaultFactory: art("PQVaultFactory"), PQSubscriptions: art("PQSubscriptions") };
const ETHERS = fs.readFileSync(path.join(ROOT, "node_modules/ethers/dist/ethers.umd.min.js"));
const TREASURY = "0xBdDCc8c84BBCb8969392867796E7E70D62Ccf1E6";
const NETS = {
  46630: { name: "Robinhood Chain Testnet", rpc: "https://rpc.testnet.chain.robinhood.com/rpc", explorer: "https://explorer.testnet.chain.robinhood.com", usdg: "0x7E955252E15c84f5768B83c41a71F9eba181802F" },
  4663: { name: "Robinhood Chain", rpc: "https://rpc.mainnet.chain.robinhood.com", explorer: "https://robinhoodchain.blockscout.com", usdg: "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168" },
};

const page = `<!doctype html><html><head><meta charset="utf-8"><title>Kaeon deploy</title>
<style>body{font:15px/1.5 Inter,system-ui,sans-serif;background:#100c20;color:#eceaf6;max-width:720px;margin:48px auto;padding:0 20px}
h1{font-weight:500;letter-spacing:-.02em}button{font:inherit;background:#a9a5f3;color:#100c20;border:0;border-radius:99px;padding:10px 22px;cursor:pointer;margin:4px 8px 4px 0}
button:disabled{opacity:.4;cursor:default}select{font:inherit;padding:8px;border-radius:8px}.log{background:#1a1530;border-radius:12px;padding:16px;margin-top:20px;white-space:pre-wrap;font:13px/1.6 ui-monospace,Consolas,monospace}
.ok{color:#9be7a0}.err{color:#ff9a9a}.soft{color:#b7b5c6}</style></head><body>
<h1>Deploy Kaeon contracts</h1>
<p class="soft">Your wallet signs every transaction. No private key is typed anywhere. Six transactions: KeyStore, Verifier, Factory, Subscriptions, then two plan settings (Pro 20 USDG, Team 100 USDG). Treasury: ${TREASURY}</p>
<p>Network: <select id="net"><option value="46630">Robinhood Chain Testnet (46630)</option><option value="4663">Robinhood Chain mainnet (4663)</option></select></p>
<button id="connect">1. Connect wallet</button><button id="go" disabled>2. Deploy</button>
<div class="log" id="log">Waiting for the wallet...</div>
<script src="/ethers.js"></script><script>
const ARTS = ${JSON.stringify(ARTS)}, NETS = ${JSON.stringify(NETS)}, TREASURY = "${TREASURY}";
const $ = (id) => document.getElementById(id); let signer;
const log = (m, c = "") => { $("log").innerHTML += "\\n" + (c ? '<span class="' + c + '">' + m + '</span>' : m); };
const inj = () => window.okxwallet || window.ethereum;
async function toChain(id) {
  const n = NETS[id], hex = "0x" + Number(id).toString(16), w = inj();
  try { await w.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hex }] }); }
  catch (e) { await w.request({ method: "wallet_addEthereumChain", params: [{ chainId: hex, chainName: n.name, rpcUrls: [n.rpc], nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, blockExplorerUrls: [n.explorer] }] }); }
}
$("connect").onclick = async () => {
  try {
    if (!inj()) return log("No wallet found. Open this page in the browser that has OKX Wallet.", "err");
    $("log").textContent = "";
    await inj().request({ method: "eth_requestAccounts" });
    const id = Number($("net").value); await toChain(id);
    const p = new ethers.BrowserProvider(inj()); signer = await p.getSigner();
    const net = await p.getNetwork(); if (Number(net.chainId) !== id) return log("Wallet is on chain " + net.chainId + ", switch it to " + id + ".", "err");
    const bal = await p.getBalance(signer.address);
    log("Connected " + signer.address + " on " + NETS[id].name);
    log("Balance " + ethers.formatEther(bal) + " ETH", bal > 0n ? "ok" : "err");
    if (bal === 0n) return log("This wallet has no ETH on this network. Get testnet ETH from a faucet first.", "err");
    $("go").disabled = false;
  } catch (e) { log(e.shortMessage || e.message, "err"); }
};
async function dep(name, args) {
  log("Deploying " + name + "... approve it in the wallet");
  const f = new ethers.ContractFactory(ARTS[name].abi, ARTS[name].bytecode, signer);
  const c = await f.deploy(...args); const r = await c.deploymentTransaction().wait();
  const a = await c.getAddress(); log(name + " " + a, "ok"); return { c, a, block: r.blockNumber };
}
$("go").onclick = async () => {
  $("go").disabled = true; $("connect").disabled = true;
  try {
    const id = Number($("net").value);
    const keys = await dep("PQKeyStore", []);
    const ver = await dep("PQVerifier", [keys.a]);
    const fac = await dep("PQVaultFactory", [ver.a]);
    const subs = await dep("PQSubscriptions", [NETS[id].usdg, TREASURY]);
    log("Setting Pro plan... approve it in the wallet"); await (await subs.c.setPlan(1, 20000000n, 30 * 86400, 1, true)).wait(); log("Pro set", "ok");
    log("Setting Team plan... approve it in the wallet"); await (await subs.c.setPlan(2, 100000000n, 30 * 86400, 5, true)).wait(); log("Team set", "ok");
    const out = { chainId: id, keyStore: keys.a, verifier: ver.a, factory: fac.a, subscriptions: subs.a, token: NETS[id].usdg, treasury: TREASURY, owner: signer.address, block: subs.block, deployedAt: new Date().toISOString() };
    const r = await fetch("/save", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(out) });
    log(r.ok ? "Saved deployments/" + id + ".json. Done, tell Claude." : "Could not save the file: " + await r.text(), r.ok ? "ok" : "err");
  } catch (e) { log(e.shortMessage || e.message, "err"); $("go").disabled = false; $("connect").disabled = false; }
};
</script></body></html>`;

const isAddr = (a) => typeof a === "string" && /^0x[0-9a-fA-F]{40}$/.test(a);
http.createServer((req, res) => {
  if (req.method === "GET" && req.url === "/") { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); return res.end(page); }
  if (req.method === "GET" && req.url === "/ethers.js") { res.writeHead(200, { "content-type": "text/javascript" }); return res.end(ETHERS); }
  if (req.method === "POST" && req.url === "/save") {
    let b = ""; req.on("data", (c) => { b += c; if (b.length > 4096) req.destroy(); });
    req.on("end", () => {
      try {
        const o = JSON.parse(b);
        if (!NETS[o.chainId] || !["keyStore", "verifier", "factory", "subscriptions", "token", "treasury", "owner"].every((k) => isAddr(o[k]))) throw new Error("bad deployment record");
        const f = path.join(ROOT, "deployments", `${o.chainId}.json`);
        if (fs.existsSync(f)) fs.copyFileSync(f, f.replace(/\.json$/, `.${Date.now()}.bak.json`));
        fs.writeFileSync(f, JSON.stringify(o, null, 2)); console.log("saved", f, o);
        res.writeHead(200); res.end("ok");
      } catch (e) { res.writeHead(400); res.end(String(e.message)); }
    });
    return;
  }
  res.writeHead(404); res.end();
}).listen(8310, "127.0.0.1", () => console.log("Kaeon deploy page: http://127.0.0.1:8310"));
