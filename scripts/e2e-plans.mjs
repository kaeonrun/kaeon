// End to end for Pro / Team on a local chain: subscribe from a real vault, relayer, alerts webhook,
// agent pass on the shared-key proxy, and the keeper's renewal.
//   npx hardhat node --port 8646                 (terminal 1)
//   npx hardhat run scripts/deploy.js --network local    (TREASURY=0x90F7…b906)
//   node scripts/e2e-plans.mjs
import { spawn } from "node:child_process";
import http from "node:http";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { JsonRpcProvider, Wallet, Contract, Interface, parseEther, keccak256, toUtf8Bytes, getAddress } from "ethers";
import { randomBytes } from "@noble/hashes/utils.js";
import { keyFromSeed, signExecute, signDigest, messageDigest } from "../signer/pqvault.mjs";

const RPC = "http://127.0.0.1:8646", PORT = 8399, HOOK = 8397, UP = 8398, BRAND = JSON.parse(readFileSync("site/brand.json", "utf8")).name;
const K = ["0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80", "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d"];
const dep = JSON.parse(readFileSync("deployments/31337.json", "utf8"));
const p = new JsonRpcProvider(RPC, 31337, { staticNetwork: true });
const boss = new Wallet(K[0], p), relayerW = new Wallet(K[1], p), gasW = Wallet.createRandom().connect(p);
let ok = 0, bad = 0; const check = (name, cond, extra = "") => { cond ? ok++ : bad++; console.log(`${cond ? "PASS" : "FAIL"}  ${name}${extra ? "  " + extra : ""}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await sleep(300); } return false; };

// webhook receiver + fake model upstream
const hooks = []; http.createServer(async (q, s) => { let b = ""; for await (const c of q) b += c; hooks.push(JSON.parse(b)); s.writeHead(204); s.end(); }).listen(HOOK);
http.createServer(async (q, s) => { for await (const _ of q); s.writeHead(200, { "content-type": "application/json" }); s.end(JSON.stringify({ ok: true })); }).listen(UP);

const server = spawn(process.execPath, ["server/index.mjs"], { env: { ...process.env, PORT: String(PORT), DATA_DIR: mkdtempSync(join(tmpdir(), "pqv-")), PLANS_CHAIN_ID: "31337", PLANS_RPC: RPC,
  RELAYER_KEY: K[1], RELAY_MAX_GWEI: "100", RELAY_BUDGET_PRO_WEI: "1000000000000000000", PLANS_ALLOW_HTTP: "1", ALERT_POLL_MS: "1000", KEEPER_POLL_MS: "2000", ANTHROPIC_API_KEY: "test", UPSTREAM_ANTHROPIC: `http://127.0.0.1:${UP}/v1/messages`, SHARED_PER_PERSON: "2" }, stdio: ["ignore", "pipe", "pipe"] });
let out = ""; server.stdout.on("data", (d) => (out += d)); server.stderr.on("data", (d) => (out += d));
const S = `http://127.0.0.1:${PORT}`;
const api = async (path, body, headers = {}) => { const r = await fetch(S + path, body ? { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) } : {}); return { status: r.status, j: await r.json().catch(() => ({})) }; };

try {
  await until(async () => (await fetch(S + "/api/plans").catch(() => null))?.ok);
  await (await boss.sendTransaction({ to: gasW.address, value: parseEther("10") })).wait();
  // a vault with 100 USDG and 1 ETH
  const k = keyFromSeed(randomBytes(32));
  const factory = new Contract(dep.factory, ["function create(bytes,bytes32) returns (address)", "event VaultCreated(address indexed vault, bytes32 indexed keyHash, address indexed creator)"], gasW);
  const rc = await (await factory.create(k.publicKey, "0x" + "00".repeat(32), { gasLimit: 15e6 })).wait();
  const KS = new Contract(dep.keyStore, ["function registerA(bytes32,uint256) returns (address)", "function registerT(bytes) returns (address)"], gasW), rho = "0x" + Buffer.from(k.publicKey.slice(0, 32)).toString("hex");
  for (const half of [0, 1]) await (await KS.registerA(rho, half, { gasLimit: 30e6 })).wait();
  await (await KS.registerT(k.publicKey, { gasLimit: 30e6 })).wait();   // registered: ~3.7M gas per action instead of ~17M
  const vault = getAddress(factory.interface.parseLog(rc.logs.find((l) => l.address.toLowerCase() === dep.factory.toLowerCase())).args.vault);
  const usdg = new Contract(dep.token, ["function mint(address,uint256)", "function balanceOf(address) view returns (uint256)", "function approve(address,uint256)"], boss);
  await (await usdg.mint(vault, 100_000_000n)).wait(); await (await boss.sendTransaction({ to: vault, value: parseEther("1") })).wait();
  const V = new Contract(vault, ["function nonce() view returns (uint256)", "function execute(address,uint256,bytes,uint256,uint256,bytes)"], gasW);
  const sign = async (to, value, data, callGas = 200000n) => { const nonce = await V.nonce(), deadline = BigInt((await p.getBlock("latest")).timestamp + 1800);
    return { to, value: String(value), data, callGas: String(callGas), deadline: String(deadline), sig: signExecute({ chainId: 31337n, vault, to, value, data, callGas, nonce, deadline }, k.secretKey) }; };
  const self = async (a) => (await (await V.execute(a.to, BigInt(a.value), a.data, BigInt(a.callGas), BigInt(a.deadline), a.sig, { gasLimit: 25e6 })).wait());

  const t0 = await usdg.balanceOf(dep.treasury);
  let r = await api(`/api/plans/status?vault=${vault}`); check("free vault shows Free", r.j.name === "Free" && r.j.plan === null);
  r = await api("/api/relay", { vault, ...(await sign(boss.address, 1n, "0x", 60000n)) }); check("relayer refuses a free vault", r.status === 402, r.j.message);

  const SUBS = new Interface(["function subscribe(uint8,uint128)"]), AP = new Interface(["function approve(address,uint256)"]);
  await self(await sign(dep.token, 0n, AP.encodeFunctionData("approve", [dep.subscriptions, 240_000_000n]), 100000n));
  await self(await sign(dep.subscriptions, 0n, SUBS.encodeFunctionData("subscribe", [1, 20_000_000n]), 200000n));
  r = await api(`/api/plans/status?vault=${vault}`); check("after subscribing: Pro, renews, relayer budget set", r.j.plan === "pro" && r.j.renews && r.j.relayBudgetWei === "1000000000000000000");
  check("treasury got 20 USDG", (await usdg.balanceOf(dep.treasury)) - t0 === 20_000_000n);

  const dest = Wallet.createRandom().address, rb = await p.getBalance(relayerW.address);
  r = await api("/api/relay", { vault, ...(await sign(dest, parseEther("0.01"), "0x", 60000n)) });
  check("relayer sends a signed transfer and pays the gas", r.status === 200 && (await p.getBalance(dest)) === parseEther("0.01") && (await p.getBalance(relayerW.address)) < rb, `gas ${r.j.gasUsed}`);
  r = await api(`/api/plans/status?vault=${vault}`); check("the fee paid is counted", BigInt(r.j.relaySpentWei) > 0n, String(r.j.relaySpentWei));
  const t = await sign(dest, parseEther("0.01"), "0x", 60000n); t.sig = t.sig.slice(0, 100) + (t.sig[100] === "a" ? "b" : "a") + t.sig.slice(101);
  r = await api("/api/relay", { vault, ...t }); check("a tampered signature is refused before sending", r.status === 400, r.j.message);
  r = await api("/api/relay", { vault: boss.address, ...(await sign(dest, 1n, "0x", 60000n)) }); check("non-factory address refused", r.status === 403);

  // alerts
  const url = `http://127.0.0.1:${HOOK}/hook`, deadline = Math.floor(Date.now() / 1000) + 600;
  const text = `${BRAND} alerts\nvault: ${vault}\nwebhook: ${url}\nchain: 31337\nvalid until: ${deadline}`;
  const msig = (txt, sk = k.secretKey) => signDigest(messageDigest({ chainId: 31337n, vault, hash: keccak256(toUtf8Bytes(txt)) }), sk);
  r = await api("/api/alerts", { vault, url, deadline, sig: msig(text, keyFromSeed(randomBytes(32)).secretKey) }); check("alerts refuse another key's signature", r.status === 401);
  r = await api("/api/alerts", { vault, url, deadline, sig: msig(text) }); check("alerts on with the owner's signature, test message sent", r.status === 200 && hooks.some((h) => h.event === "test"));
  await (await boss.sendTransaction({ to: vault, value: parseEther("0.25") })).wait();
  check("a deposit reaches the webhook", await until(() => hooks.some((h) => h.event === "Received")), hooks.find((h) => h.event === "Received")?.text);
  await api("/api/relay", { vault, ...(await sign(dest, parseEther("0.02"), "0x", 60000n)) });
  check("a signed send reaches the webhook", await until(() => hooks.some((h) => h.event === "Executed")), hooks.find((h) => h.event === "Executed")?.text);

  // agent pass on the shared-key proxy (free limit set to 2 for the test)
  const exp = Math.floor(Date.now() / 1000) + 86400;
  const pass = Buffer.from(JSON.stringify({ v: vault, e: exp, s: msig(`${BRAND} agent pass\nvault: ${vault}\nchain: 31337\nvalid until: ${exp}`) })).toString("base64url");
  r = await api("/api/pass/check", { pass }); check("agent pass checks out: pro, 200 a day", r.status === 200 && r.j.perDay === 200);
  const call = (h) => api("/api/shared/anthropic/v1/messages", { model: "claude-opus-5-5", max_tokens: 10, messages: [] }, h);
  const free = []; for (let i = 0; i < 3; i++) free.push((await call({})).status);
  check("free: third request of the day is refused", free.join(",") === "200,200,429", free.join(","));
  const paid = []; for (let i = 0; i < 4; i++) paid.push((await call({ "x-kaeon-pass": pass })).status);
  check("with the pass: past the free limit", paid.every((s) => s === 200), paid.join(","));
  r = await api("/api/pass/check", { pass: pass.slice(0, -4) + "AAAA" }); check("a broken pass is refused", r.status === 401);

  // keeper renews in the last two days
  await p.send("evm_increaseTime", [29 * 86400]); await p.send("evm_mine", []);
  check("keeper renews the subscription", await until(async () => (await usdg.balanceOf(dep.treasury)) - t0 === 40_000_000n, 20000));
} catch (e) { bad++; console.log("ERROR", e.stack || e.message); }
finally { server.kill(); console.log(`\n${ok} passed, ${bad} failed`); if (bad) console.log("--- server log\n" + out); process.exit(bad ? 1 : 0); }
