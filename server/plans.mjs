// Pro and Team: what the $20 / $100 a month buys, run by this server.
//  - Relayer: submits a subscriber's signed vault actions and pays the gas, up to an ETH budget per paid period.
//  - Alerts: posts vault activity (sends, agent payments, deposits, key and allowance changes) to a Discord
//    or any https webhook. Setting the webhook needs an ML-DSA-65 signature from the vault's owner key.
//  - Agent pass: an owner-signed token that lifts the terminal agent's shared-key limit for the plan.
//  - Keeper: calls renew() on subscriptions in their last two days, so payments go through on time.
// Plans and payments live in the PQSubscriptions contract; this file only reads them and acts on them.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import https from "node:https";
import { JsonRpcProvider, Wallet, Contract, Interface, keccak256, toUtf8Bytes, getAddress, isAddress, getBytes, formatEther, formatUnits } from "ethers";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { messageDigest } from "../signer/pqvault.mjs";

const NETS = {
  46630: { rpc: "https://rpc.testnet.chain.robinhood.com/rpc", explorer: "https://explorer.testnet.chain.robinhood.com", usdg: "0x7E955252E15c84f5768B83c41a71F9eba181802F" },
  4663: { rpc: "https://rpc.mainnet.chain.robinhood.com", explorer: "https://robinhoodchain.blockscout.com", usdg: "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168" },
};
export const PLANS = {
  // budgetWei: what the relayer may spend on gas per paid period (fees actually paid, not gas units).
  // sharedChars: daily size budget for the agent's shared key (prompt characters), on top of the request count.
  1: { id: 1, key: "pro", name: "Pro", price: 20, budgetWei: 5_000_000_000_000_000n, sharedPerDay: 200, sharedChars: 1_500_000, seats: 1 },
  2: { id: 2, key: "team", name: "Team", price: 100, budgetWei: 25_000_000_000_000_000n, sharedPerDay: 1000, sharedChars: 6_000_000, seats: 5 },
};
const SUBS_ABI = ["function planOf(address) view returns (uint8 plan, address payer, uint64 paidUntil)", "function subs(address) view returns (uint8 plan, uint64 paidUntil, bool renew)",
  "function treasury() view returns (address)", "function renew(address)", "function memberCount(address) view returns (uint16)",
  "event Subscribed(address indexed account, uint8 indexed plan, uint256 paidUntil, uint256 amount)", "event Renewed(address indexed account, uint8 indexed plan, uint256 paidUntil, uint256 amount)"];
const VAULT_ABI = ["function execute(address to, uint256 value, bytes data, uint256 callGas, uint256 deadline, bytes sig)", "function keyPointer() view returns (address)", "function KEYS() view returns (address)",
  "event Executed(uint256 indexed nonce, address indexed to, uint256 value)", "event KeyRotated(bytes32 indexed oldKeyHash, bytes32 indexed newKeyHash, address pointer)",
  "event SessionSet(address indexed agent, address token, uint256 dailyLimit, uint256 expiry)", "event Spent(address indexed agent, address indexed to, address token, uint256 amount)",
  "event Received(address indexed from, uint256 amount)", "error Expired()", "error BadSignature()", "error NotEnoughGas()", "error CallFailed(bytes reason)"];
const WHY = { BadSignature: "the signature doesn't match this vault's owner key", Expired: "the signed action has expired", NotEnoughGas: "it was signed with too little gas", CallFailed: "the receiving contract rejected the call" };
const VAULT = new Interface(VAULT_ABI);
const MAX_RELAY_GAS = 25_000_000n;
const short = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`;

export function createPlans({ root, dataDir, brand = "Kaeon", env = process.env, log = console.log } = {}) {
  const chainId = Number(env.PLANS_CHAIN_ID || 4663), net = NETS[chainId] || {};
  let dep = null; try { dep = JSON.parse(readFileSync(join(root, "deployments", `${chainId}.json`), "utf8")); } catch { /* not deployed on this chain */ }
  const enabled = !!(dep?.subscriptions && dep?.factory);
  const provider = new JsonRpcProvider(env.PLANS_RPC || net.rpc, chainId, { staticNetwork: true });
  const relayer = env.RELAYER_KEY ? new Wallet(env.RELAYER_KEY, provider) : null;
  const usdg = env.PLANS_TOKEN || dep?.token || net.usdg;
  const subs = enabled ? new Contract(dep.subscriptions, SUBS_ABI, provider) : null;
  const factory = enabled ? new Contract(dep.factory, ["function isVault(address) view returns (bool)"], provider) : null;
  const explorer = env.PLANS_EXPLORER || net.explorer || "";

  // ---- state: gas used per paid period, webhooks, agent-pass usage
  const DATA = dataDir || join(root, "data"), FILE = join(DATA, "plans.json");
  let st = { gas: {}, alerts: {}, shared: { day: "", used: {} }, cursor: {}, accounts: [], tried: {}, cool: {}, alertSeen: {} };
  try { st = { ...st, ...JSON.parse(readFileSync(FILE, "utf8")) }; } catch { /* fresh */ }
  const pending = new Map();   // payer -> relay requests waiting
  const save = () => { try { mkdirSync(DATA, { recursive: true }); writeFileSync(FILE, JSON.stringify(st)); } catch (e) { log("plans: save failed", e.message); } };

  // small bounded caches: an attacker sending random vaults or passes can't grow them without limit
  const capped = (m, max) => { if (m.size > max) m.delete(m.keys().next().value); };
  const planCache = new Map();
  async function planOf(vault) {
    const c = planCache.get(vault); if (c && c.v && c.t > Date.now() - 20_000) return c.v;   // only active plans are cached, so a new subscriber counts at once
    const [plan, payer, until] = await subs.planOf(vault);
    const v = Number(plan) && PLANS[Number(plan)] ? { plan: PLANS[Number(plan)], payer, until: Number(until) } : null;
    planCache.delete(vault); if (v) { planCache.set(vault, { t: Date.now(), v }); capped(planCache, 5000); } return v;
  }
  const isVault = async (v) => factory.isVault(v);
  // relayer spending per paid period, in wei (kept as a decimal string in the state file)
  function gasRow(p) { const r = st.gas[p.payer]; if (!r || r.until !== p.until || typeof r.wei !== "string") st.gas[p.payer] = { until: p.until, wei: "0" }; return st.gas[p.payer]; }
  const spent = (g) => BigInt(g.wei), addSpent = (g, d) => { const n = BigInt(g.wei) + d; g.wei = (n < 0n ? 0n : n).toString(); };
  const budgetOf = (pl) => BigInt(env[`RELAY_BUDGET_${pl.plan.key.toUpperCase()}_WEI`] || pl.plan.budgetWei);

  /** Checks an ML-DSA-65 signature from the vault's owner key over `text` (EIP-712 Message(hash)). */
  async function ownerSigned(vault, text, sig) {
    const v = new Contract(vault, VAULT_ABI, provider);
    const [ptr, keys] = await Promise.all([v.keyPointer(), v.KEYS()]);
    const pk = await new Contract(keys, ["function loadKey(address) view returns (bytes)"], provider).loadKey(ptr);
    const digest = messageDigest({ chainId, vault, hash: keccak256(toUtf8Bytes(text)) });
    try { return ml_dsa65.verify(getBytes(sig), getBytes(digest), getBytes(pk)); } catch { return false; }
  }
  const alertText = (vault, url, deadline) => `${brand} alerts\nvault: ${vault}\nwebhook: ${url}\nchain: ${chainId}\nvalid until: ${deadline}`;
  const passText = (vault, exp) => `${brand} agent pass\nvault: ${vault}\nchain: ${chainId}\nvalid until: ${exp}`;

  // per-IP rate limit for the routes that cost RPC calls or signature checks
  const hits = new Map();
  const who = (req) => { const ip = String((req.socket.remoteAddress === "127.0.0.1" && req.headers["x-real-ip"]) || req.socket.remoteAddress || "?").replace(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i, "$1");
    if (isIP(ip) !== 6) return ip; const w = v6Words(ip); return w ? w.slice(0, 4).map((x) => x.toString(16)).join(":") + "::/64" : ip; };   // IPv6: one /64 is one person
  function limited(req, per = 30) { const ip = who(req); const m = Math.floor(Date.now() / 60_000), k = `${ip}|${m}`;
    const n = (hits.get(k) || 0) + 1; hits.set(k, n); capped(hits, 20_000); return n > per; }

  // relayer sends one transaction at a time so nonces never collide
  let queue = Promise.resolve();
  const serial = (fn) => { const p = queue.then(fn, fn); queue = p.catch(() => {}); return p; };

  // Webhooks go only to public addresses: no loopback, private, link-local, metadata or other special IPs, and no
  // redirects. The address checked is the address connected to (pinned), so DNS rebinding can't swap it.
  function v4Private(ip) {
    const [a, b, c] = ip.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) || (a === 192 && b === 0 && (c === 0 || c === 2)) || (a === 198 && (b === 18 || b === 19)) ||
      (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113) || a >= 224;
  }
  function v6Words(ip) {   // full 8 x 16-bit words, with a trailing dotted IPv4 folded in
    let s = ip.toLowerCase().split("%")[0];
    const m = /(\d+\.\d+\.\d+\.\d+)$/.exec(s);
    if (m) { const [a, b, c, d] = m[1].split(".").map(Number); s = s.slice(0, -m[1].length) + ((a << 8) | b).toString(16) + ":" + ((c << 8) | d).toString(16); }
    const [h, t] = s.split("::"); const head = h ? h.split(":") : [], tail = t !== undefined ? (t ? t.split(":") : []) : [];
    const words = [...head, ...Array(Math.max(0, 8 - head.length - tail.length)).fill("0"), ...tail].map((x) => parseInt(x || "0", 16));
    return words.length === 8 && words.every((w) => w >= 0 && w <= 0xffff) ? words : null;
  }
  function privateIp(ip) {
    if (isIP(ip) === 4) return v4Private(ip);
    if (isIP(ip) !== 6) return true;
    const w = v6Words(ip); if (!w) return true;
    const v4 = (hi, lo) => v4Private(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
    if (w.slice(0, 5).every((x) => x === 0) && (w[5] === 0xffff || w[5] === 0)) return w[5] === 0 && w[6] === 0 && w[7] <= 1 ? true : v4(w[6], w[7]);   // ::, ::1, ::a.b.c.d, ::ffff:a.b.c.d
    if (w[0] === 0x64 && w[1] === 0xff9b) return true;                       // NAT64
    if (w[0] === 0x2002) return v4(w[1], w[2]);                              // 6to4
    if (w[0] === 0x2001 && w[1] === 0) return true;                          // Teredo
    if (w[0] === 0x2001 && w[1] === 0xdb8) return true;                      // documentation
    if ((w[0] & 0xfe00) === 0xfc00 || (w[0] & 0xffc0) === 0xfe80 || (w[0] & 0xffc0) === 0xfec0 || (w[0] & 0xff00) === 0xff00) return true;
    return false;
  }
  /** Resolves a webhook host to one public address, or null. */
  async function publicAddress(url) {
    const u = new URL(url); if (u.protocol !== "https:" || u.username || u.password) return null;
    const host = u.hostname.replace(/^\[|\]$/g, "");
    if (isIP(host)) return privateIp(host) ? null : { address: host, family: isIP(host) };
    const addrs = await lookup(host, { all: true }).catch(() => []);
    return addrs.length && addrs.every((x) => !privateIp(x.address)) ? addrs[0] : null;
  }
  async function publicUrl(url) { return env.PLANS_ALLOW_HTTP === "1" ? true : !!(await publicAddress(url)); }
  async function post(url, text, data) {
    const body = JSON.stringify(/discord(app)?\.com\/api\/webhooks\//.test(url) ? { content: text.slice(0, 1900), username: brand } : { text, ...data });
    if (env.PLANS_ALLOW_HTTP === "1") {   // local tests only
      const r = await fetch(url, { method: "POST", redirect: "manual", headers: { "content-type": "application/json" }, body, signal: AbortSignal.timeout(8000) });
      if (!(r.status >= 200 && r.status < 300)) throw new Error("the webhook didn't accept the message"); return;
    }
    const a = await publicAddress(url); if (!a) throw new Error("not a public https address");
    const u = new URL(url);
    await new Promise((resolve, reject) => {
      const rq = https.request({ host: u.hostname.replace(/^\[|\]$/g, ""), servername: isIP(u.hostname.replace(/^\[|\]$/g, "")) ? undefined : u.hostname, port: u.port || 443,
        path: u.pathname + u.search, method: "POST", headers: { "content-type": "application/json", "content-length": Buffer.byteLength(body) }, timeout: 8000,
        lookup: (_h, opts, cb) => opts?.all ? cb(null, [{ address: a.address, family: a.family }]) : cb(null, a.address, a.family) },   // connect to the address we checked
        (r) => { r.resume(); r.on("end", () => r.statusCode >= 200 && r.statusCode < 300 ? resolve() : reject(new Error("the webhook didn't accept the message"))); });
      const hard = setTimeout(() => rq.destroy(new Error("the webhook took too long")), 10_000);   // total deadline, not just idle time
      rq.on("timeout", () => rq.destroy(new Error("the webhook timed out"))); rq.on("error", (e) => { clearTimeout(hard); reject(e); }); rq.on("close", () => clearTimeout(hard)); rq.end(body);
    });
  }

  // ---- HTTP
  const send = (res, code, obj) => { res.writeHead(code, { "content-type": "application/json", "access-control-allow-origin": "*", "cache-control": "no-store" }); res.end(JSON.stringify(obj)); };
  async function body(req) { let raw = ""; for await (const c of req) { raw += c; if (raw.length > 64_000) throw Object.assign(new Error("too large"), { code: 413 }); } return JSON.parse(raw || "{}"); }
  const fail = (res, code, message) => send(res, code, { error: true, message });

  async function handle(req, res, url) {
    const p = url.pathname;
    if (req.method === "OPTIONS") { res.writeHead(204, { "access-control-allow-origin": "*", "access-control-allow-methods": "GET, POST", "access-control-allow-headers": "content-type", "access-control-max-age": "86400" }); return res.end(); }
    try {
      if (p === "/api/plans") return send(res, 200, { enabled, chainId, subscriptions: dep?.subscriptions || null, factory: dep?.factory || null, token: usdg,
        treasury: enabled ? await subs.treasury().catch(() => null) : null, relayer: relayer?.address || null, plans: Object.values(PLANS).map((x) => ({ ...x, budgetWei: budgetOf({ plan: x }).toString() })) });
      if (!enabled) return fail(res, 503, "Plans aren't open on this network yet.");
      if ((p === "/api/plans/status" || p === "/api/pass/check" || p === "/api/alerts") && limited(req)) return fail(res, 429, "Too many requests. Wait a minute.");
      if (p === "/api/relay" && limited(req, 12)) return fail(res, 429, "Too many relay requests. Wait a minute.");
      if (p === "/api/plans/status") {
        const vault = url.searchParams.get("vault"); if (!isAddress(vault || "")) return fail(res, 400, "Add ?vault=0x…");
        const a = getAddress(vault), [own, pl] = await Promise.all([subs.subs(a), planOf(a)]);
        const g = pl ? gasRow(pl) : null, al = st.alerts[a];
        return send(res, 200, { vault: a, plan: pl?.plan.key || null, name: pl?.plan.name || "Free", payer: pl?.payer || null, paidUntil: pl?.until || 0, renews: !!own.renew && Number(own.plan) > 0,
          members: Number(await subs.memberCount(a)), relaySpentWei: g ? g.wei : "0", relayBudgetWei: pl ? budgetOf(pl).toString() : "0", sharedPerDay: pl?.plan.sharedPerDay || 20,
          alerts: al ? { kind: /discord/.test(al.url) ? "discord" : "webhook" } : null, relayer: !!relayer });
      }
      if (p === "/api/relay" && req.method === "POST") {
        if (!relayer) return fail(res, 503, "The relayer is off on this server.");
        const b = await body(req);
        if (!isAddress(b.vault || "") || !isAddress(b.to || "")) return fail(res, 400, "vault and to must be addresses.");
        const vault = getAddress(b.vault);
        if (!(await isVault(vault))) return fail(res, 403, "The relayer only serves vaults made by the official factory.");
        let args; try { args = [getAddress(b.to), BigInt(b.value || 0), String(b.data || "0x"), BigInt(b.callGas), BigInt(b.deadline), String(b.sig || "")]; } catch { return fail(res, 400, "Bad action fields."); }
        const pl0 = await planOf(vault); if (!pl0) return fail(res, 402, "The relayer is part of Pro and Team. Subscribe in the wallet first.");
        if ((pending.get(pl0.payer) || 0) >= 2) return fail(res, 429, "Two of your actions are already waiting for the relayer. Try again when they're done.");
        if ((st.cool[pl0.payer] || 0) > Date.now()) return fail(res, 429, "An action relayed for this plan failed on-chain, so the relayer is paused for it for an hour. Pay gas yourself meanwhile.");
        pending.set(pl0.payer, (pending.get(pl0.payer) || 0) + 1);
        const v = new Contract(vault, VAULT_ABI, relayer);
        try {
          return await serial(async () => {
            // everything is checked again here, one request at a time, so parallel requests can't overrun the quota
            const pl = await planOf(vault); if (!pl) return fail(res, 402, "The relayer is part of Pro and Team.");
            const g = gasRow(pl), left = budgetOf(pl) - spent(g);
            const fee = await provider.getFeeData(), cap = BigInt(Math.round(Number(env.RELAY_MAX_GWEI || 0.1) * 1e9));
            const maxFeePerGas = fee.maxFeePerGas ?? fee.gasPrice, maxPriorityFeePerGas = fee.maxPriorityFeePerGas ?? 0n;
            if (maxFeePerGas > cap) return fail(res, 503, "Gas is unusually expensive right now, so the relayer is waiting. Try later or pay gas yourself.");
            const fees = { maxFeePerGas, maxPriorityFeePerGas };
            let est; try { est = await v.execute.estimateGas(...args, fees); } catch (e) { return fail(res, 400, `The vault would reject this action: ${WHY[e.revert?.name] || (e.data ? "the signature or the call doesn't check out" : e.shortMessage || "simulation failed")}. Nothing was sent.`); }
            const limit = (est * 12n) / 10n, reserve = limit * maxFeePerGas;   // the most this transaction can cost
            if (est > MAX_RELAY_GAS) return fail(res, 400, "This action needs more gas than the relayer pays for one action.");
            if (reserve > left) return fail(res, 429, `This period's relayer budget (${formatEther(budgetOf(pl))} ETH) is used up. It resets on ${new Date(pl.until * 1000).toISOString().slice(0, 10)}, or pay gas yourself.`);
            addSpent(g, reserve); save();   // reserved before sending; settled to the real fee below
            const cost = (r) => BigInt(r.gasUsed) * BigInt(r.gasPrice ?? r.effectiveGasPrice ?? maxFeePerGas);
            let rc;
            try {
              const tx = await v.execute(...args, { gasLimit: limit, ...fees });
              rc = await tx.wait(1, 180_000);   // never hang the queue on a dropped transaction
            } catch (e) {
              const paid = e.receipt ? cost(e.receipt) : 0n;   // a revert still costs gas: the plan pays for it
              addSpent(g, paid - reserve); if (e.receipt) st.cool[pl.payer] = Date.now() + 3600_000;
              if (e.code === "TIMEOUT") { addSpent(g, reserve); st.cool[pl.payer] = Date.now() + 600_000; }   // still pending: keep it counted
              save(); log(`relay ${short(vault)} failed: ${e.shortMessage || e.message}`);
              return fail(res, e.code === "TIMEOUT" ? 504 : 400, e.code === "TIMEOUT" ? "The action was sent but isn't confirmed yet. Check the explorer before trying again." : "The action failed on-chain. Its gas was counted, and the relayer is paused for this plan for an hour.");
            }
            addSpent(g, cost(rc) - reserve); save();
            log(`relay ${short(vault)} ${rc.hash} gas ${rc.gasUsed}`);
            return send(res, 200, { hash: rc.hash, status: rc.status, gasUsed: Number(rc.gasUsed), budgetLeftWei: (budgetOf(pl) - spent(g)).toString() });
          });
        } finally { const n = (pending.get(pl0.payer) || 1) - 1; if (n) pending.set(pl0.payer, n); else pending.delete(pl0.payer); }
      }
      if (p === "/api/alerts" && req.method === "POST") {
        const b = await body(req);
        if (!isAddress(b.vault || "")) return fail(res, 400, "vault must be an address.");
        const vault = getAddress(b.vault), url2 = String(b.url || ""), deadline = Number(b.deadline);
        if (url2 && (url2.length > 500 || !(env.PLANS_ALLOW_HTTP === "1" ? /^https?:\/\/[^\s]+$/ : /^https:\/\/[^\s]+$/).test(url2))) return fail(res, 400, "The webhook must be an https URL.");
        if (deadline <= (st.alertSeen[vault] || 0)) return fail(res, 409, "A newer alerts setting was already saved. Sign again.");
        if (!(deadline > Date.now() / 1000 && deadline < Date.now() / 1000 + 86400)) return fail(res, 400, "The signature has expired. Sign again.");
        if (!(await isVault(vault))) return fail(res, 403, "Alerts only work for vaults made by the official factory.");
        if (url2 && !(await planOf(vault))) return fail(res, 402, "Alerts are part of Pro and Team.");
        if (!(await ownerSigned(vault, alertText(vault, url2, deadline), b.sig))) return fail(res, 401, "That isn't a signature from this vault's owner key.");
        st.alertSeen[vault] = deadline;   // an older signed request can't be replayed after this
        if (!url2) { delete st.alerts[vault]; save(); return send(res, 200, { ok: true, alerts: null }); }
        if (!(await publicUrl(url2))) return fail(res, 400, "That webhook doesn't point to a public https address.");
        await post(url2, `${brand}: alerts are on for vault ${short(vault)}. You'll get a message here when it moves funds or changes settings.`, { event: "test", vault }).catch(() => { throw Object.assign(new Error("Couldn't post to that webhook. Check the URL."), { code: 400 }); });
        st.alerts[vault] = { url: url2, since: Date.now() }; save();
        return send(res, 200, { ok: true });
      }
      if (p === "/api/pass/check" && req.method === "POST") { const b = await body(req); const r = await passInfo(String(b.pass || "")); return r ? send(res, 200, r) : fail(res, 401, "That agent pass isn't valid, or the plan has ended."); }
      return fail(res, 404, "Unknown plans route.");
    } catch (e) {
      if (typeof e.code === "number") return fail(res, e.code, e.message);
      if (e instanceof SyntaxError) return fail(res, 400, "The request body isn't JSON.");
      log("plans:", e.shortMessage || e.message); return fail(res, 500, "Something went wrong on the server. Try again.");
    }
  }

  // ---- agent pass (x-kaeon-pass header on shared-key requests)
  const passCache = new Map(), passBad = new Map();
  async function passInfo(pass) {
    if (!enabled || !pass || pass.length > 12_000) return null;
    let j; try { j = JSON.parse(Buffer.from(pass, "base64url").toString()); } catch { return null; }
    if (!isAddress(j.v || "") || !(j.e > Date.now() / 1000) || j.e > Date.now() / 1000 + 31 * 86400) return null;
    const vault = getAddress(j.v), key = keccak256(toUtf8Bytes(pass)), c = passCache.get(key);
    if (!c || c.t < Date.now() - 10 * 60_000) {   // re-checked every 10 minutes, so a rotated key ends old passes
      passCache.delete(key);
      if ((passBad.get(key) || 0) > Date.now()) return null;   // a failed pass isn't checked again for a minute
      if (!(await isVault(vault)) || !(await ownerSigned(vault, passText(vault, j.e), String(j.s || "")))) { passBad.set(key, Date.now() + 60_000); capped(passBad, 5000); return null; }
      passCache.set(key, { t: Date.now() }); capped(passCache, 5000);
    }
    const pl = await planOf(vault); if (!pl) return null;
    return { vault, plan: pl.plan.key, payer: pl.payer, perDay: pl.plan.sharedPerDay, chars: pl.plan.sharedChars, expires: j.e };
  }
  /** For the shared-key proxy: who to count and how many requests a day, or null for the free limit. */
  async function sharedLimit(req) {
    const pass = req.headers["x-kaeon-pass"]; if (!pass) return null;
    if (limited(req, 60)) return null;   // pass checks cost RPC calls: a flood falls back to the free limit
    const r = await passInfo(String(pass)).catch(() => null); return r ? { who: `plan:${r.payer}`, perDay: r.perDay, chars: r.chars } : null;
  }

  // ---- watcher: vault events -> webhooks
  const describe = (ev, vault, hash) => {
    const v = short(vault), link = explorer ? `${explorer}/tx/${hash}` : hash;
    switch (ev.name) {
      case "Executed": return `Vault ${v} ran signed action #${ev.args.nonce}${ev.args.value > 0n ? `, sending ${formatEther(ev.args.value)} ETH` : ""} to ${short(ev.args.to)}. ${link}`;
      case "Spent": return `Vault ${v}: agent ${short(ev.args.agent)} paid ${ev.args.token === "0x0000000000000000000000000000000000000000" ? `${formatEther(ev.args.amount)} ETH` : `${formatUnits(ev.args.amount, 6)} USDG`} to ${short(ev.args.to)}. ${link}`;
      case "Received": return `Vault ${v} received ${formatEther(ev.args.amount)} ETH from ${short(ev.args.from)}. ${link}`;
      case "KeyRotated": return `Vault ${v}: the owner key was rotated. If this wasn't you, act now. ${link}`;
      case "SessionSet": return ev.args.agent === "0x0000000000000000000000000000000000000000" ? `Vault ${v}: the agent allowance was revoked. ${link}` : `Vault ${v}: allowance set for agent ${short(ev.args.agent)}. ${link}`;
      default: return null;
    }
  };
  async function watch() {
    const vaults = Object.keys(st.alerts); if (!vaults.length) return;
    const head = await provider.getBlockNumber();
    const from = st.cursor.alerts ? st.cursor.alerts + 1 : head;
    if (from > head) return;
    const to = Math.min(head, from + 4999);   // catch up in chunks instead of skipping blocks
    const logs = await provider.getLogs({ address: vaults, fromBlock: from, toBlock: to });
    const per = new Map();   // vault -> messages this round (at most 5 each, then one summary)
    for (const l of logs) {
      let ev; try { ev = VAULT.parseLog(l); } catch { continue; } if (!ev) continue;
      const vault = getAddress(l.address); if (!st.alerts[vault]) continue;
      const text = describe(ev, vault, l.transactionHash); if (!text) continue;
      if (!per.has(vault)) per.set(vault, []); per.get(vault).push({ text, ev: ev.name, tx: l.transactionHash });
    }
    await Promise.allSettled([...per].map(async ([vault, msgs]) => {
      if (!(await planOf(vault).catch(() => null))) return;   // plan ended: stay quiet
      const url = st.alerts[vault].url;
      for (const m of msgs.slice(0, 5)) await post(url, m.text, { event: m.ev, vault, tx: m.tx }).catch((e) => log("alert post failed", short(vault), e.message));
      if (msgs.length > 5) await post(url, `Vault ${short(vault)}: ${msgs.length - 5} more events in the last minute. See the explorer.`, { event: "more", vault }).catch(() => {});
    }));
    st.cursor.alerts = to; save();
  }

  // ---- keeper: renew subscriptions in their last two days
  async function keep() {
    if (!relayer) return;
    const head = await provider.getBlockNumber();
    let from = st.cursor.subs ?? (dep.block || Math.max(0, head - 200_000));
    for (let a = from; a <= head; a += 10_000) {
      const logs = await provider.getLogs({ address: dep.subscriptions, fromBlock: a, toBlock: Math.min(head, a + 9_999) });
      for (const l of logs) { const ev = subs.interface.parseLog(l); if (ev?.name === "Subscribed" && !st.accounts.includes(ev.args.account)) st.accounts.push(ev.args.account); }
    }
    st.cursor.subs = head + 1; save();
    const now = (await provider.getBlock("latest")).timestamp;   // chain time decides when renew() is allowed
    for (const acct of st.accounts) {
      const s = await subs.subs(acct); if (!s.renew || !Number(s.plan) || Number(s.paidUntil) - now > 2 * 86400 || now > Number(s.paidUntil) + 3 * 86400) continue;
      if (st.tried[acct] && Date.now() - st.tried[acct] < 6 * 3600_000) continue;
      st.tried[acct] = Date.now(); save();
      await serial(async () => { const k = subs.connect(relayer); try { await k.renew.estimateGas(acct); const rc = await (await k.renew(acct)).wait(1, 180_000); log(`renewed ${short(acct)} ${rc.hash}`); delete st.tried[acct]; save(); }
        catch (e) { log(`renew ${short(acct)} not possible yet: ${e.shortMessage || e.message}`); } });
    }
  }

  function start() {
    if (!enabled) { log(`plans: off (no deployments/${chainId}.json with subscriptions + factory)`); return; }
    log(`plans: on, chain ${chainId}, subscriptions ${dep.subscriptions}, relayer ${relayer ? relayer.address : "off"}`);
    const loop = (fn, ms) => { const run = () => fn().catch((e) => log("plans:", e.shortMessage || e.message)).finally(() => setTimeout(run, ms)); setTimeout(run, 3000); };
    loop(watch, Number(env.ALERT_POLL_MS || 20_000)); loop(keep, Number(env.KEEPER_POLL_MS || 30 * 60_000));
  }
  return { handle, sharedLimit, start, passText, alertText, chainId, watch, keep };
}
