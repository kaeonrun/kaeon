// Single-file wallet: makes the ML-DSA-65 owner key and an ordinary gas key, keeps both encrypted in this
// browser (scrypt + AES-256-GCM), deploys and registers the vault, and signs every vault action locally.
// It talks only to the Robinhood Chain RPC of the network the user picked.
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { scryptAsync } from "@noble/hashes/scrypt.js";
import { gcm } from "@noble/ciphers/aes.js";
import { randomBytes, bytesToHex, hexToBytes } from "@noble/hashes/utils.js";
import { JsonRpcProvider, Wallet, Contract, ContractFactory, Interface, TypedDataEncoder, getAddress, isAddress,
  parseEther, parseUnits, formatEther, formatUnits, keccak256, hexlify, ZeroHash, ZeroAddress } from "ethers";
import C from "./contracts.json";

export const BRAND = typeof __BRAND__ !== "undefined" ? __BRAND__ : "Kaeon"; // set at build time from site/brand.json
// Where Pro / Team services live: this page's own server when it's served over http(s), else the site URL from the build.
const SERVICE = /^https?:/.test(location.protocol) ? location.origin : (typeof __SERVICE__ !== "undefined" ? __SERVICE__ : "");
const SUBS = new Interface(["function subscribe(uint8,uint128)", "function cancel()", "function resume()", "function addMember(address)", "function join(address)", "function invited(address,address) view returns (bool)", "event MemberInvited(address indexed team, address indexed member)"]);
const APPROVE = new Interface(["function approve(address,uint256) returns (bool)"]);
const MESSAGE_TYPES = { Message: [{ name: "hash", type: "bytes32" }] };
const PLAN_PRICE = { 1: 20, 2: 100 };   // USDG per 30 days, fixed in this wallet: the server can't change what you approve
const planContracts = () => { const d = C.deployments?.[S.chainId]; return d?.subscriptions && d?.token ? { subscriptions: getAddress(d.subscriptions), token: getAddress(d.token) } : null; };
const STORE = "kaeon.wallet.v1";
const KDF = { N: 2 ** 17, r: 8, p: 1 };
const NETWORKS = {
  46630: { name: "Robinhood Chain Testnet", short: "Testnet", rpc: "https://rpc.testnet.chain.robinhood.com/rpc", explorer: "https://explorer.testnet.chain.robinhood.com",
    usdg: "0x7E955252E15c84f5768B83c41a71F9eba181802F", faucet: "https://faucet.testnet.chain.robinhood.com", beta: false },
  4663: { name: "Robinhood Chain", short: "Mainnet beta", rpc: "https://rpc.mainnet.chain.robinhood.com", explorer: "https://robinhoodchain.blockscout.com",
    usdg: "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168", faucet: null, beta: true, capEth: "0.05" },
};
const ERC20 = ["function balanceOf(address) view returns (uint256)", "function transfer(address,uint256) returns (bool)"];
const VAULT = new Interface(C.PQVault.abi);
const EXECUTE_TYPES = { Execute: [{ name: "to", type: "address" }, { name: "value", type: "uint256" }, { name: "data", type: "bytes" },
  { name: "callGas", type: "uint256" }, { name: "nonce", type: "uint256" }, { name: "deadline", type: "uint256" }] };

// ------------------------------------------------------------------ state + crypto
let S = null;          // decrypted state while unlocked
let KEY = null;        // AES key derived from the password (the password itself is not kept)
let KDF_SALT = null;
let KDF_USED = KDF;    // the scrypt parameters KEY was made with, so seal() writes what open() needs
const $ = (id) => document.getElementById(id);
const enc = new TextEncoder(), dec = new TextDecoder();

async function deriveKey(password, salt, kdf = KDF) { return scryptAsync(enc.encode(password), salt, { ...kdf, dkLen: 32 }); }
function seal(state) {
  const iv = randomBytes(12);
  const ct = gcm(KEY, iv).encrypt(enc.encode(JSON.stringify(state)));
  return { app: BRAND, v: 1, kdf: { ...KDF_USED, salt: bytesToHex(KDF_SALT) }, iv: bytesToHex(iv), ct: bytesToHex(ct) };
}
async function open(blob, password) {
  const k = { N: Number(blob.kdf.N), r: Number(blob.kdf.r), p: Number(blob.kdf.p) };
  if (!(k.N >= 2 ** 14 && k.N <= 2 ** 20 && (k.N & (k.N - 1)) === 0 && k.r >= 1 && k.r <= 16 && k.p >= 1 && k.p <= 4)) throw new Error("This backup's settings aren't ones this wallet makes.");
  const key = await deriveKey(password, hexToBytes(blob.kdf.salt), k);
  let pt; try { pt = gcm(key, hexToBytes(blob.iv)).decrypt(hexToBytes(blob.ct)); } catch { throw new Error("Wrong password for this wallet."); }
  KEY = key; KDF_SALT = hexToBytes(blob.kdf.salt); KDF_USED = k;
  return JSON.parse(dec.decode(pt));
}
function save() { localStorage.setItem(STORE, JSON.stringify(seal(S))); }
const stored = () => { try { return JSON.parse(localStorage.getItem(STORE)); } catch { return null; } };

const ownerKey = (seed = S.seed) => ml_dsa65.keygen(hexToBytes(seed));
const net = () => NETWORKS[S.chainId];
const rpcUrl = () => S.rpc?.[S.chainId] || net().rpc;
let provider = null;
function chain() { if (!provider) provider = new JsonRpcProvider(rpcUrl(), S.chainId, { staticNetwork: true }); return provider; }
const gas = () => new Wallet(S.gasKey, chain());
const deployment = () => S.deployments?.[S.chainId] || C.deployments?.[S.chainId] || null;
const vaultC = (runner = chain()) => new Contract(S.vault, C.PQVault.abi, runner);

// ------------------------------------------------------------------ UI helpers
function show(view) { for (const v of document.querySelectorAll("[data-view]")) v.hidden = v.dataset.view !== view; }
function toast(msg, kind = "ok") { const t = $("toast"); t.textContent = msg; t.className = `toast show ${kind}`; clearTimeout(toast._t); toast._t = setTimeout(() => (t.className = "toast"), 4200); }
function busy(btn, on, label) { if (!btn) return; if (on) { btn.dataset.label = btn.textContent; btn.textContent = label || "Working…"; btn.disabled = true; } else { btn.textContent = btn.dataset.label || btn.textContent; btn.disabled = false; } }
function steps(list) { $("steps").innerHTML = list.map((s) => `<li class="${s.state || ""}">${s.label}</li>`).join(""); $("steps").hidden = !list.length; }
const esc = (x) => String(x ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const isHash = (h) => /^0x[0-9a-fA-F]{64}$/.test(String(h || ""));
const short = (a) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "");
const link = (kind, v) => `${net().explorer}/${kind}/${v}`;
function humanError(e) {
  const m = String(e?.shortMessage || e?.reason || e?.message || e);
  const inner = [e?.error?.message, e?.info?.error?.message, e?.error?.error?.message, e?.data?.message].filter(Boolean).join(" ");
  if (/insufficient funds|enough funds|exceeds balance/i.test(m + " " + inner) || e?.code === "INSUFFICIENT_FUNDS") return "The gas account has too little ETH to pay the fee. Send it ETH, then try again.";
  if (/could not coalesce/i.test(m) && inner) return inner.length > 220 ? inner.slice(0, 220) + "…" : inner;
  if (/insufficient funds/i.test(m)) return "The gas account has too little ETH to pay the fee. Send it ETH, then try again.";
  if (/BadSignature/.test(m)) return "The vault rejected the signature. This wallet may hold a key the vault no longer answers to: restore your newest backup.";
  if (/Expired/.test(m)) return "The signed action expired before it was mined. Send it again.";
  if (/OverDailyLimit/.test(m)) return "That is over the agent's daily limit.";
  if (/CallFailed/.test(m)) return "The vault ran the action, but the receiving contract rejected it. Nothing moved.";
  if (/network|fetch|ECONN|timeout/i.test(m)) return "Network unreachable, or the RPC is on the wrong chain. Check Settings.";
  return m.length > 220 ? m.slice(0, 220) + "…" : m;
}
function log(kind, text, hash) { S.activity = [{ t: Date.now(), kind, text, hash, chainId: S.chainId }, ...(S.activity || [])].slice(0, 50); save(); renderActivity(); }

// ------------------------------------------------------------------ transactions
async function sendTx(label, txPromiseFn) {
  const tx = await txPromiseFn();
  toast(`${label}: sent, waiting for the block…`);
  const rc = await tx.wait();
  if (rc.status !== 1) throw new Error(`${label} failed on-chain.`);
  return rc;
}
async function withGas(contract, method, args, extra = {}) {
  const est = await contract[method].estimateGas(...args, extra);
  return contract[method](...args, { ...extra, gasLimit: (est * 12n) / 10n });
}

/** Signs an Execute action with the owner key and has the gas account submit it. */
async function execute({ to, value = 0n, data = "0x", callGas }, seed = S.seed) {
  const v = vaultC(gas());
  const nonce = await v.nonce();
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 1800);
  const domain = { name: "Kaeon", version: "1", chainId: S.chainId, verifyingContract: S.vault };
  const digest = TypedDataEncoder.hash(domain, EXECUTE_TYPES, { to, value, data, callGas, nonce, deadline }); // computed here, not by the RPC
  const sig = hexlify(ml_dsa65.sign(hexToBytes(digest.slice(2)), ownerKey(seed).secretKey));
  if (PLAN?.plan && PLAN.relayer && $("useRelay")?.checked) {   // Pro / Team: the relayer submits and pays the gas
    toast("Signed. The relayer is sending it…");
    const r = await api("/api/relay", { vault: S.vault, to, value: String(value), data, callGas: String(callGas), deadline: String(deadline), sig });
    if (!isHash(r.hash)) throw new Error("The relayer gave no transaction.");
    const rc = await chain().waitForTransaction(r.hash, 1, 120_000);   // trust our own RPC, not the relayer's word
    if (!rc) throw new Error("The relayed transaction didn't show up on the chain. Check the activity before trying again.");
    return checked(rc, nonce);
  }
  return checked(await sendTx("Signed action", () => withGas(v, "execute", [to, value, data, callGas, deadline, sig])), nonce);
}
/** A mined execute either ran (Executed) or spent its nonce on a failed call (ExecutionFailed). */
function checked(rc, nonce) {
  if (!rc || rc.status !== 1) throw new Error("The action failed on-chain. Nothing moved.");
  const evs = rc.logs.filter((l) => l.address.toLowerCase() === S.vault.toLowerCase()).map((l) => { try { return VAULT.parseLog(l); } catch { return null; } }).filter(Boolean);
  if (evs.some((e) => e.name === "ExecutionFailed" && e.args.nonce === nonce)) throw new Error("The vault ran your signed action, but the receiving contract rejected it. Nothing moved.");
  if (!evs.some((e) => e.name === "Executed" && e.args.nonce === nonce)) throw new Error("That transaction didn't run your signed action. Nothing moved.");
  return rc;
}
/** Signs a text with the owner key as an EIP-712 Message(hash), the same thing the vault's ERC-1271 checks. */
function signText(text) {
  const domain = { name: "Kaeon", version: "1", chainId: S.chainId, verifyingContract: S.vault };
  const digest = TypedDataEncoder.hash(domain, MESSAGE_TYPES, { hash: keccak256(enc.encode(text)) });
  return hexlify(ml_dsa65.sign(hexToBytes(digest.slice(2)), ownerKey().secretKey));
}
async function api(path, body) {
  if (!SERVICE) throw new Error("Plans need the website: open the wallet from the site to use them.");
  const r = await fetch(SERVICE + path, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {});
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.message || `The server answered ${r.status}.`); return j;
}

// ------------------------------------------------------------------ Pro / Team
let PLAN = null, PLANINFO = null;
async function renderPlan() {
  const box = $("plans"); if (!box) return;
  try {
    PLANINFO = PLANINFO || await api("/api/plans");
    const pc = planContracts();
    if (!pc || !PLANINFO.enabled || PLANINFO.chainId !== S.chainId || PLANINFO.subscriptions?.toLowerCase() !== pc.subscriptions.toLowerCase()) { box.hidden = !SERVICE; PLAN = null; $("planNow").textContent = PLANINFO.chainId === S.chainId ? "Plans aren't open yet." : `Plans run on chain ${PLANINFO.chainId}. Switch to it to subscribe.`; $("planBuy").hidden = $("planHave").hidden = true; return; }
    box.hidden = false;
    PLAN = await api(`/api/plans/status?vault=${S.vault}`);
    PLAN.name = { pro: "Pro", team: "Team" }[PLAN.plan] || "Free";   // our own labels, not the server's text
    $("planBadge").textContent = PLAN.name; $("planBadge").className = `badge ${PLAN.plan ? "" : "warn"}`;
    $("planBuy").hidden = !!PLAN.plan; $("planHave").hidden = !PLAN.plan;
    if (!PLAN.plan) {
      $("planNow").textContent = "Free: you pay your own gas, the agent's shared key allows 20 requests a day.";
      let inv = ZeroAddress; try {   // the newest team that invited this vault and hasn't withdrawn it
        const sc = new Contract(pc.subscriptions, SUBS, chain()), from = Number(C.deployments?.[S.chainId]?.block || 0);
        const logs = await sc.queryFilter(sc.filters.MemberInvited(null, S.vault), from);
        for (const l of logs.reverse()) { const t = getAddress(l.args.team); if (await sc.invited(t, S.vault)) { inv = t; break; } }
      } catch {}
      $("joinBox").hidden = inv === ZeroAddress; if (inv !== ZeroAddress) { $("joinFrom").textContent = short(getAddress(inv)); $("joinBtn").dataset.team = getAddress(inv); }
      return;
    }
    const team = isAddress(PLAN.payer || "") && PLAN.payer.toLowerCase() !== S.vault.toLowerCase();
    $("planNow").innerHTML = `<b>${esc(PLAN.name)}</b>${team ? ` through team ${esc(short(getAddress(PLAN.payer)))}` : ""}, paid until ${esc(new Date(Number(PLAN.paidUntil) * 1000).toLocaleDateString())}${team ? "" : PLAN.renews ? ", renews automatically" : ", won't renew"}. Relayer budget used ${esc(formatEther(BigInt(PLAN.relaySpentWei || 0)).slice(0, 8))} of ${esc(formatEther(BigInt(PLAN.relayBudgetWei || 0)))} ETH.${PLAN.alerts ? " Alerts are on." : ""}`;
    $("useRelay").disabled = !PLAN.relayer; if (!PLAN.relayer) $("useRelay").checked = false;
    $("planRenewToggle").hidden = team; $("planRenewToggle").textContent = PLAN.renews ? "Cancel renewal" : "Turn renewal back on";
    $("teamBox").hidden = !(PLAN.plan === "team" && !team);
  } catch (e) { box.hidden = !SERVICE; $("planNow").textContent = humanError(e); }
}
async function subscribe(btn) {
  const id = Number(document.querySelector("input[name=planPick]:checked").value), usd = PLAN_PRICE[id], name = id === 2 ? "Team" : "Pro", pc = planContracts();
  if (!usd || !pc) return toast("Plans aren't set up for this network in this wallet.", "err");
  const price = parseUnits(String(usd), 6), usdg = new Contract(pc.token, ERC20, chain());
  if ((await usdg.balanceOf(S.vault)) < price) return toast(`The vault needs ${usd} USDG for the first period.`, "err");
  if (!confirm(`${name}: ${usd} USDG now, then ${usd} USDG every 30 days until you cancel.\n\nYou'll sign:\n1. Allow ${short(pc.subscriptions)} (the plans contract) to take up to ${usd * 12} USDG (12 periods) from this vault.\n2. Subscribe to ${name}.`)) return;
  busy(btn, true, "Signing 1 of 2…");
  try {
    await execute({ to: pc.token, data: APPROVE.encodeFunctionData("approve", [pc.subscriptions, price * 12n]), callGas: 100000n });
    busy(btn, false); busy(btn, true, "Signing 2 of 2…");
    const rc = await execute({ to: pc.subscriptions, data: SUBS.encodeFunctionData("subscribe", [id, price]), callGas: 200000n });   // price is the most it may charge
    log("plan", `Subscribed to ${name}: ${usd} USDG`, rc.hash); toast(`${name} is on.`); await render();
  } catch (e) { toast(humanError(e), "err"); } finally { busy(btn, false); }
}
async function toggleRenew(btn) {
  busy(btn, true, "Signing…");
  try { const rc = await execute({ to: planContracts().subscriptions, data: SUBS.encodeFunctionData(PLAN.renews ? "cancel" : "resume", []), callGas: 80000n });
    log("plan", PLAN.renews ? "Renewal cancelled" : "Renewal back on", rc.hash); toast(PLAN.renews ? "Renewal cancelled. Your paid time stays." : "Renewal is back on."); await render(); }
  catch (e) { toast(humanError(e), "err"); } finally { busy(btn, false); }
}
async function saveAlerts(btn) {
  const local = /^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(SERVICE);   // a local dev server may use an http test webhook
  const url = $("alertUrl").value.trim(); if (url && !(local ? /^https?:\/\//.test(url) : /^https:\/\//.test(url))) return toast("Use an https webhook URL.", "err");
  busy(btn, true, "Signing…");
  try { const deadline = Math.floor(Date.now() / 1000) + 600;
    const text = `${BRAND} alerts\nvault: ${S.vault}\nwebhook: ${url}\nchain: ${S.chainId}\nvalid until: ${deadline}`;
    await api("/api/alerts", { vault: S.vault, url, deadline, sig: signText(text) });
    toast(url ? "Alerts are on. A test message was sent." : "Alerts are off."); $("alertUrl").value = ""; await renderPlan(); }
  catch (e) { toast(humanError(e), "err"); } finally { busy(btn, false); }
}
function makePass() {
  const exp = Math.floor(Date.now() / 1000) + 30 * 86400;
  const sig = signText(`${BRAND} agent pass\nvault: ${S.vault}\nchain: ${S.chainId}\nvalid until: ${exp}`);
  const pass = btoa(JSON.stringify({ v: S.vault, e: exp, s: sig })).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  $("passOut").value = pass; navigator.clipboard.writeText(pass).then(() => toast("Pass copied. In the agent: /pass <paste>. Valid 30 days.")).catch(() => toast("Pass made. Copy it from the box."));
}
async function addMember(btn) {
  const a = $("teamAddr").value.trim(); if (!isAddress(a)) return toast("Paste the member's vault address.", "err");
  busy(btn, true, "Signing…");
  try { const rc = await execute({ to: planContracts().subscriptions, data: SUBS.encodeFunctionData("addMember", [getAddress(a)]), callGas: 120000n });
    log("plan", `Team invite sent: ${short(a)}`, rc.hash); toast("Invite sent. That vault joins from its own wallet (Plan card, Join team)."); $("teamAddr").value = ""; await renderPlan(); }
  catch (e) { toast(humanError(e), "err"); } finally { busy(btn, false); }
}
async function joinTeam(btn) {
  const team = btn.dataset.team; if (!isAddress(team || "")) return;
  if (!confirm(`Join the team of vault ${short(team)}? Its plan will cover this vault until you leave or they remove you.`)) return;
  busy(btn, true, "Signing…");
  try { const rc = await execute({ to: planContracts().subscriptions, data: SUBS.encodeFunctionData("join", [team]), callGas: 120000n });
    log("plan", `Joined team ${short(team)}`, rc.hash); toast("You're on the team plan."); await render(); }
  catch (e) { toast(humanError(e), "err"); } finally { busy(btn, false); }
}

// ------------------------------------------------------------------ setup: deploy, create, register
async function ensureDeployment(report) {
  let d = deployment();
  if (d && (await chain().getCode(d.factory)) !== "0x") return d;
  d = { ...(S.deployments?.[S.chainId] || {}) };
  const w = gas();
  if (!d.keyStore || (await chain().getCode(d.keyStore)) === "0x") {
    report("Deploying the key store");
    const c = await new ContractFactory(C.PQKeyStore.abi, C.PQKeyStore.bytecode, w).deploy(); await c.waitForDeployment();
    d.keyStore = await c.getAddress(); S.deployments = { ...S.deployments, [S.chainId]: d }; save();
  }
  if (!d.verifier || (await chain().getCode(d.verifier)) === "0x") {
    report("Deploying the ML-DSA-65 verifier");
    const c = await new ContractFactory(C.PQVerifier.abi, C.PQVerifier.bytecode, w).deploy(d.keyStore); await c.waitForDeployment();
    d.verifier = await c.getAddress(); S.deployments = { ...S.deployments, [S.chainId]: d }; save();
  }
  report("Deploying the vault factory");
  const c = await new ContractFactory(C.PQVaultFactory.abi, C.PQVaultFactory.bytecode, w).deploy(d.verifier); await c.waitForDeployment();
  d.factory = await c.getAddress(); S.deployments = { ...S.deployments, [S.chainId]: d }; save();
  return d;
}

async function registerKey(pk, report) {
  const d = deployment();
  const keys = new Contract(d.keyStore, C.PQKeyStore.abi, gas());
  const rho = hexlify(pk.slice(0, 32)), kh = keccak256(pk);
  const [a0, a1, t] = await Promise.all([keys.aTable(rho, 0), keys.aTable(rho, 1), keys.tTable(kh)]);
  if (a0 === ZeroAddress) { report("Registering the key, part 1 of 3"); await sendTx("Register", () => withGas(keys, "registerA", [rho, 0])); }
  if (a1 === ZeroAddress) { report("Registering the key, part 2 of 3"); await sendTx("Register", () => withGas(keys, "registerA", [rho, 1])); }
  if (t === ZeroAddress) { report("Registering the key, part 3 of 3"); await sendTx("Register", () => withGas(keys, "registerT", [pk])); }
}
async function isRegistered(pk) {
  const d = deployment(); if (!d) return false;
  const keys = new Contract(d.keyStore, C.PQKeyStore.abi, chain());
  return keys.isRegistered(keccak256(pk), hexlify(pk.slice(0, 32)));
}

async function createVault(btn) {
  busy(btn, true, "Setting up…");
  const list = [];
  const report = (label) => { list.forEach((s) => (s.state = "done")); list.push({ label, state: "now" }); steps(list); };
  try {
    if ((await chain().getBalance(gas().address)) === 0n) throw new Error("The gas account is empty. Fund it first.");
    const d = await ensureDeployment(report);
    const { publicKey } = ownerKey();
    if (!S.vault) {
      report("Creating your vault");
      const f = new Contract(d.factory, C.PQVaultFactory.abi, gas());
      const rc = await sendTx("Create vault", () => withGas(f, "create", [publicKey, ZeroHash]));
      const ev = rc.logs.filter((l) => l.address.toLowerCase() === d.factory.toLowerCase()).map((l) => { try { return f.interface.parseLog(l); } catch { return null; } }).find((x) => x?.name === "VaultCreated");
      if (!ev) throw new Error("The factory didn't report a new vault.");
      const va = getAddress(ev.args.vault), vc = new Contract(va, C.PQVault.abi, chain());
      if (!(await f.isVault(va)) || (await vc.keyHash()) !== keccak256(publicKey)) throw new Error("The new vault doesn't answer to your key. Nothing was saved.");
      S.vault = va; save(); log("vault", "Vault created", rc.hash);
    }
    await registerKey(publicKey, report);
    list.forEach((s) => (s.state = "done")); steps(list);
    toast("Vault ready. Download a fresh backup so it includes the vault address.");
    await render();
  } catch (e) { toast(humanError(e), "err"); report("Stopped. Press Create vault again to carry on from here."); list[list.length - 1].state = "err"; steps(list); }
  finally { busy(btn, false); }
}

// ------------------------------------------------------------------ actions
async function sendFromVault(btn) {
  const to = $("sendTo").value.trim(), amt = $("sendAmt").value.trim(), asset = $("sendAsset").value;
  if (!isAddress(to)) return toast("Enter a valid receiving address.", "err");
  if (!(Number(amt) > 0)) return toast("Enter an amount above zero.", "err");
  busy(btn, true, "Signing…");
  try {
    let action;
    if (asset === "ETH") action = { to: getAddress(to), value: parseEther(amt), data: "0x", callGas: 60000n };
    else { const data = new Interface(ERC20).encodeFunctionData("transfer", [getAddress(to), parseUnits(amt, 6)]); action = { to: net().usdg, data, callGas: 120000n }; }
    const rc = await execute(action);
    log("send", `Sent ${amt} ${asset} to ${short(to)}`, rc.hash);
    toast(`Sent ${amt} ${asset}. Verified on-chain.`);
    $("sendAmt").value = ""; await render();
  } catch (e) { toast(humanError(e), "err"); } finally { busy(btn, false); }
}

async function setAllowance(btn) {
  const agent = $("agAddr").value.trim(), lim = $("agLimit").value.trim(), asset = $("agAsset").value, days = Number($("agDays").value);
  if (!isAddress(agent)) return toast("Enter the agent's address.", "err");
  if (!(Number(lim) > 0)) return toast("Enter a daily limit above zero.", "err");
  if (!(days >= 1 && days <= 365)) return toast("Days must be between 1 and 365.", "err");
  if (net().beta) {
    if (asset !== "ETH") return toast("During the mainnet beta an allowance is ETH only.", "err");
    if (Number(lim) > Number(net().capEth)) return toast(`During the mainnet beta the daily limit is at most ${net().capEth} ETH.`, "err");
  }
  busy(btn, true, "Signing…");
  try {
    const token = asset === "ETH" ? ZeroAddress : net().usdg, limit = asset === "ETH" ? parseEther(lim) : parseUnits(lim, 6);
    const expiry = BigInt(Math.floor(Date.now() / 1000) + days * 86400);
    const data = VAULT.encodeFunctionData("setSession", [getAddress(agent), token, limit, expiry]);
    const rc = await execute({ to: S.vault, data, callGas: 150000n });
    log("agent", `Allowance: ${short(agent)} up to ${lim} ${asset} a day for ${days} days`, rc.hash);
    toast("Allowance set."); await render();
  } catch (e) { toast(humanError(e), "err"); } finally { busy(btn, false); }
}
async function revokeAllowance(btn) {
  busy(btn, true, "Signing…");
  try {
    const rc = await execute({ to: S.vault, data: VAULT.encodeFunctionData("setSession", [ZeroAddress, ZeroAddress, 0, 0]), callGas: 150000n });
    log("agent", "Allowance revoked", rc.hash); toast("Allowance revoked."); await render();
  } catch (e) { toast(humanError(e), "err"); } finally { busy(btn, false); }
}

async function rotateKey(btn) {
  const pw = $("rotPw").value;
  busy(btn, true, "Checking password…");
  try {
    await open(stored(), pw); // re-checks the password
    const list = []; const report = (label) => { list.forEach((s) => (s.state = "done")); list.push({ label, state: "now" }); steps(list); };
    if (!S.pendingSeed) { S.pendingSeed = bytesToHex(randomBytes(32)); save(); } // saved, encrypted, before anything is sent
    const next = ownerKey(S.pendingSeed);
    const onChain = await vaultC().keyHash();
    if (onChain !== keccak256(next.publicKey)) {
      report("Signing the switch with your current key");
      const rc = await execute({ to: S.vault, data: VAULT.encodeFunctionData("rotateKey", [next.publicKey]), callGas: 3_000_000n });
      log("rotate", "Owner key rotated", rc.hash);
    }
    if ((await vaultC().keyHash()) !== keccak256(next.publicKey)) throw new Error("The vault still answers to your current key, so nothing changed. Your current key is kept.");
    S.seed = S.pendingSeed; delete S.pendingSeed; save();
    await registerKey(next.publicKey, report);
    list.forEach((s) => (s.state = "done")); steps(list);
    $("rotPw").value = "";
    toast("New key installed. Download a backup now: older ones hold the old key.");
    await render();
  } catch (e) { toast(humanError(e), "err"); } finally { busy(btn, false); }
}
async function finishRegistering(btn) {
  busy(btn, true, "Registering…");
  try { const list = []; await registerKey(ownerKey().publicKey, (label) => { list.forEach((s) => (s.state = "done")); list.push({ label, state: "now" }); steps(list); }); list.forEach((s) => (s.state = "done")); steps(list); await render(); }
  catch (e) { toast(humanError(e), "err"); } finally { busy(btn, false); }
}

// After a restore or an interrupted rotation: keep whichever key the vault answers to.
async function reconcileKeys() {
  if (!S.vault || !S.pendingSeed) return;
  try {
    const onChain = await vaultC().keyHash();
    if (onChain === keccak256(ownerKey(S.pendingSeed).publicKey)) { S.seed = S.pendingSeed; delete S.pendingSeed; save(); }
    else if (onChain === keccak256(ownerKey().publicKey)) { delete S.pendingSeed; save(); }
  } catch { toast("A key rotation was left unfinished and the network can't be reached to check it. Both keys are kept.", "err"); }
}

// ------------------------------------------------------------------ render
function renderActivity() {
  const rows = (S.activity || []).filter((a) => a.chainId === S.chainId);
  $("activity").innerHTML = rows.length ? rows.map((a) => `<li><span>${esc(new Date(a.t).toLocaleString())}</span><b>${esc(a.text)}</b>${isHash(a.hash) ? `<a href="${esc(link("tx", a.hash))}" target="_blank" rel="noopener">tx ↗</a>` : ""}</li>`).join("") : `<li class="muted">Nothing yet.</li>`;
}
async function render() {
  const n = net(), g = gas();
  $("netName").textContent = n.name; $("netBadge").textContent = n.short; $("netBadge").className = `badge ${n.beta ? "warn" : ""}`;
  $("gasAddr").textContent = g.address; $("gasLink").href = link("address", g.address);
  $("faucet").hidden = !n.faucet; if (n.faucet) $("faucet").href = n.faucet;
  $("hasVault").hidden = !S.vault; $("noVault").hidden = !!S.vault;
  $("ownerKeyHash").textContent = short(keccak256(ownerKey().publicKey));
  renderActivity();
  try {
    const gb = await chain().getBalance(g.address);
    $("gasBal").textContent = `${Number(formatEther(gb)).toFixed(5)} ETH`;
    if (!S.vault) return;
    $("vaultAddr").textContent = S.vault; $("vaultLink").href = link("address", S.vault);
    const v = vaultC(), usdg = new Contract(n.usdg, ERC20, chain());
    const [eb, ub, ses, spent, kh, reg] = await Promise.all([chain().getBalance(S.vault), usdg.balanceOf(S.vault).catch(() => 0n), v.session(), v.spentToday(), v.keyHash(), isRegistered(ownerKey().publicKey)]);
    $("vEth").textContent = Number(formatEther(eb)).toFixed(5); $("vUsdg").textContent = Number(formatUnits(ub, 6)).toFixed(2);
    $("capWarn").hidden = !(n.beta && eb > parseEther(n.capEth));
    $("keyMismatch").hidden = kh === keccak256(ownerKey().publicKey);
    $("finishReg").hidden = reg;
    if (ses.agent !== ZeroAddress && Number(ses.expiry) * 1000 > Date.now()) {
      const isEth = ses.token === ZeroAddress, f = (x) => (isEth ? formatEther(x) : formatUnits(x, 6));
      $("agNow").innerHTML = `<b>${esc(short(ses.agent))}</b> can send up to <b>${esc(f(ses.dailyLimit))} ${isEth ? "ETH" : "USDG"}</b> a day until ${esc(new Date(Number(ses.expiry) * 1000).toLocaleDateString())}. Spent today: ${esc(f(spent))}.`;
      $("agRevoke").hidden = false;
    } else { $("agNow").textContent = "No allowance set."; $("agRevoke").hidden = true; }
    await renderPlan();
  } catch (e) { toast(humanError(e), "err"); }
}

// ------------------------------------------------------------------ lock / create / restore
// A wallet opened with weaker scrypt settings (an old backup) is sealed again with today's settings.
async function upgradeKdf(pw) {
  if (KDF_USED.N >= KDF.N && KDF_USED.r >= KDF.r) return;
  KDF_SALT = randomBytes(16); KDF_USED = KDF; KEY = await deriveKey(pw, KDF_SALT); save();
}
async function unlock(btn) {
  busy(btn, true, "Unlocking…");
  try { const pw = $("unlockPw").value; S = await open(stored(), pw); $("unlockPw").value = ""; await upgradeKdf(pw); provider = null; show("app"); await reconcileKeys(); await render(); }
  catch (e) { toast(humanError(e), "err"); } finally { busy(btn, false); }
}
async function create(btn) {
  const pw = $("newPw").value, pw2 = $("newPw2").value;
  if (pw.length < 12) return toast("Use a password of at least 12 characters.", "err");
  if (pw !== pw2) return toast("The two passwords don't match.", "err");
  if (!$("newAck").checked) return toast("Please confirm you understand there is no recovery.", "err");
  busy(btn, true, "Making keys…");
  try {
    KDF_SALT = randomBytes(16); KDF_USED = KDF; KEY = await deriveKey(pw, KDF_SALT);
    S = { seed: bytesToHex(randomBytes(32)), gasKey: Wallet.createRandom().privateKey, chainId: Number($("newNet").value), vault: null, deployments: {}, rpc: {}, activity: [] };
    save(); provider = null; $("newPw").value = $("newPw2").value = "";
    show("app"); await render(); downloadBackup();
  } catch (e) { toast(humanError(e), "err"); } finally { busy(btn, false); }
}
function downloadBackup() {
  const blob = new Blob([JSON.stringify(seal(S), null, 2)], { type: "application/json" });
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `${BRAND.toLowerCase()}-backup-${new Date().toISOString().slice(0, 10)}.json` });
  a.click(); URL.revokeObjectURL(a.href);
}
async function restore(btn) {
  const f = $("restoreFile").files[0]; if (!f) return toast("Pick the backup file.", "err");
  busy(btn, true, "Restoring…");
  try {
    let blob; try { blob = JSON.parse(await f.text()); } catch { throw new Error("This file is not a backup."); }
    if (!blob?.ct || !blob?.kdf?.salt || !blob?.iv) throw new Error("This file is not a backup.");
    const old = localStorage.getItem(STORE);
    if (old && old !== JSON.stringify(blob)) {
      if (!confirm("This browser already holds a wallet. Restoring replaces it. A copy of the current one will be downloaded first, keep it until you're sure you no longer need it.\n\nReplace it?")) return;
      const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([old], { type: "application/json" })), download: `${BRAND.toLowerCase()}-replaced-wallet-${new Date().toISOString().slice(0, 10)}.json` });
      a.click(); URL.revokeObjectURL(a.href);
    }
    const pw = $("restorePw").value; S = await open(blob, pw); $("restorePw").value = ""; save(); await upgradeKdf(pw); provider = null;
    show("app"); await reconcileKeys(); await render(); toast("Wallet restored.");
  } catch (e) { toast(humanError(e), "err"); } finally { busy(btn, false); }
}
function lock() { S = null; KEY = null; provider = null; for (const id of ["rotPw", "unlockPw", "restorePw"]) { const e = $(id); if (e) e.value = ""; } show("unlock"); }
// Locks itself after 15 minutes without any input, so an unattended unlocked tab doesn't keep the keys in memory.
let idleTimer = null;
function armIdle() { clearTimeout(idleTimer); idleTimer = setTimeout(() => { if (S) { lock(); toast("Locked after 15 minutes idle."); } }, 15 * 60 * 1000); }
for (const ev of ["pointerdown", "keydown", "wheel", "touchstart"]) addEventListener(ev, armIdle, { passive: true });
function removeDevice() {
  if ($("rmConfirm").value !== "REMOVE") return toast('Type REMOVE to confirm.', "err");
  localStorage.removeItem(STORE); S = null; KEY = null; show("welcome"); toast("Keys removed from this browser.");
}
async function saveRpc(btn) {
  const url = $("rpcUrl").value.trim();
  busy(btn, true, "Checking…");
  try {
    if (url) { const p = new JsonRpcProvider(url); const id = Number((await p.getNetwork()).chainId); if (id !== S.chainId) throw new Error(`That RPC is on chain ${id}, not ${S.chainId}.`); S.rpc = { ...S.rpc, [S.chainId]: url }; }
    else { const r = { ...S.rpc }; delete r[S.chainId]; S.rpc = r; }
    save(); provider = null; toast("RPC saved."); await render();
  } catch (e) { toast(humanError(e), "err"); } finally { busy(btn, false); }
}

// ------------------------------------------------------------------ wire up
const on = (id, fn) => $(id).addEventListener("click", (e) => fn(e.currentTarget));
window.addEventListener("DOMContentLoaded", () => {
  document.title = `${BRAND} wallet`;
  for (const el of document.querySelectorAll("[data-brand]")) el.textContent = BRAND;
  show(stored() ? "unlock" : "welcome");
  on("goCreate", () => show("create")); on("goRestore", () => show("restore")); on("goRestore2", () => show("restore"));
  for (const b of document.querySelectorAll("[data-back]")) b.addEventListener("click", () => show(stored() ? "unlock" : "welcome"));
  on("unlockBtn", unlock); $("unlockPw").addEventListener("keydown", (e) => e.key === "Enter" && unlock($("unlockBtn")));
  on("createBtn", create); on("restoreBtn", restore);
  on("createVault", createVault); on("sendBtn", sendFromVault); on("agSet", setAllowance); on("agRevoke", revokeAllowance);
  on("rotBtn", rotateKey); on("finishReg", finishRegistering); on("backupBtn", downloadBackup); on("lockBtn", lock);
  on("rmBtn", removeDevice); on("rpcSave", saveRpc); on("refresh", () => render());
  on("planSub", subscribe); on("planRenewToggle", toggleRenew); on("alertSave", saveAlerts); on("passMake", makePass); on("teamAdd", addMember); on("joinBtn", joinTeam);
  on("copyGas", () => navigator.clipboard.writeText(gas().address).then(() => toast("Gas account address copied.")));
  on("copyVault", () => navigator.clipboard.writeText(S.vault).then(() => toast("Vault address copied.")));
});
