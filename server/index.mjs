// Web server: the static site, the wallet, release downloads, install scripts, and the shared-key proxy the
// terminal agent uses when the user has no key (Anthropic + NVIDIA, default model only, per-person and global
// daily caps, output capped at 8,192 tokens). Prompts pass through and are never stored; only counts are kept.
import http from "node:http";
import { readFileSync, existsSync, statSync, createReadStream, writeFileSync, mkdirSync } from "node:fs";
import { join, extname, normalize, sep } from "node:path";
import { isIP } from "node:net";
import { fileURLToPath } from "node:url";
import { createPlans } from "./plans.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SITE = join(ROOT, "site", "dist"), REL = join(ROOT, "release");
const PORT = Number(process.env.PORT || 8300), HOST = process.env.HOST || "127.0.0.1";
const LIMITS = { perPerson: Number(process.env.SHARED_PER_PERSON || 20), global: Number(process.env.SHARED_GLOBAL || 200), maxTokens: 8192,
  bodyChars: Number(process.env.SHARED_MAX_BODY || 400_000),            // one request: about 100k tokens at most
  personChars: Number(process.env.SHARED_PERSON_CHARS || 300_000),      // free, per person per day
  globalChars: Number(process.env.SHARED_GLOBAL_CHARS || 6_000_000),    // free pool, everyone, per day
  planGlobalChars: Number(process.env.SHARED_PLAN_GLOBAL_CHARS || 60_000_000) };   // all plans together, per day
const MODELS = { anthropic: "claude-opus-5-5", nvidia: "nvidia/nemotron-3.5-super-vl-120b-a12b" };
const UPSTREAM = { anthropic: process.env.UPSTREAM_ANTHROPIC || "https://api.anthropic.com/v1/messages", nvidia: process.env.UPSTREAM_NVIDIA || "https://integrate.api.nvidia.com/v1/chat/completions" };
const KEYS = { anthropic: process.env.ANTHROPIC_API_KEY, nvidia: process.env.NVIDIA_API_KEY };
const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml", ".json": "application/json", ".png": "image/png", ".mp4": "video/mp4", ".webp": "image/webp", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8", ".sh": "text/plain; charset=utf-8", ".ps1": "text/plain; charset=utf-8" };

// ---- daily counters (UTC day), persisted so a restart doesn't reset them
const DATA = process.env.DATA_DIR || join(ROOT, "data");
const STATE = join(DATA, "shared-usage.json");
let usage = { day: "", global: 0, people: {}, chars: {}, globalChars: 0, planChars: 0 };
try { usage = { ...usage, ...JSON.parse(readFileSync(STATE, "utf8")) }; } catch { /* fresh */ }
const today = () => new Date().toISOString().slice(0, 10);
const fresh = () => { if (usage.day !== today()) usage = { day: today(), global: 0, people: {}, chars: {}, globalChars: 0, planChars: 0 }; };
const persist = () => { try { mkdirSync(DATA, { recursive: true }); writeFileSync(STATE, JSON.stringify(usage)); } catch { /* counting still works in memory */ } };
// Counts one request of `size` prompt characters. Returns a refusal message, or null and a function that undoes it.
function take(person, size, { perDay = LIMITS.perPerson, chars = LIMITS.personChars, plan = false } = {}) {
  fresh();
  const used = usage.people[person] || 0, usedChars = usage.chars[person] || 0;
  if (used >= perDay) return [`shared_limit: you've used today's ${perDay} shared requests.`];
  if (usedChars + size > chars) return [`shared_limit: today's shared-key size budget is used up (long conversations count more). /clear helps, or use your own key.`];
  if (!plan && (usage.global >= LIMITS.global || usage.globalChars + size > LIMITS.globalChars)) return [`shared_limit: today's shared requests for everyone are used up.`];
  if (plan && usage.planChars + size > LIMITS.planGlobalChars) return [`shared_limit: the shared key is at today's limit for all plans. Try again tomorrow or use your own key.`];
  usage.people[person] = used + 1; usage.chars[person] = usedChars + size;
  if (plan) usage.planChars += size; else { usage.global++; usage.globalChars += size; }
  persist();
  const day = usage.day;
  return [null, () => { if (usage.day !== day) return; fresh(); usage.people[person] = Math.max(0, (usage.people[person] || 1) - 1); usage.chars[person] = Math.max(0, (usage.chars[person] || size) - size);
    if (plan) usage.planChars = Math.max(0, usage.planChars - size); else { usage.global = Math.max(0, usage.global - 1); usage.globalChars = Math.max(0, usage.globalChars - size); } persist(); }];
}
// nginx sets X-Real-IP from the PROXY protocol address (overwriting anything the client sent); direct hits use the socket.
const ipOf = (req) => (req.socket.remoteAddress === "127.0.0.1" && req.headers["x-real-ip"] ? req.headers["x-real-ip"] : req.socket.remoteAddress || "").toString();
// One person = one IPv4 address or one IPv6 /64 (a home or VPS gets a whole /64, so single addresses are free to rotate).
function personOf(req) {
  const ip = ipOf(req).replace(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i, "$1");
  if (isIP(ip) !== 6) return ip;
  const [h, t = ""] = ip.toLowerCase().split("::"), head = h ? h.split(":") : [], tail = t ? t.split(":") : [];
  const w = [...head, ...Array(Math.max(0, 8 - head.length - tail.length)).fill("0"), ...tail];
  return w.slice(0, 4).map((x) => parseInt(x || "0", 16).toString(16)).join(":") + "::/64";
}
let BRAND = "Kaeon"; try { BRAND = JSON.parse(readFileSync(join(ROOT, "site", "brand.json"), "utf8")).name; } catch { try { BRAND = JSON.parse(readFileSync(join(ROOT, "brand.json"), "utf8")).name; } catch { /* default */ } }
const plans = createPlans({ root: ROOT, dataDir: DATA, brand: BRAND });
const send = (res, code, obj, h = {}) => { res.writeHead(code, { "content-type": "application/json", ...h }); res.end(JSON.stringify(obj)); };

// What the terminal agent sends, and nothing else.
const ANTHROPIC_KEYS = ["model", "messages", "system", "max_tokens", "stream", "temperature", "top_p", "top_k", "stop_sequences", "tools", "tool_choice"];
const OPENAI_KEYS = ["model", "messages", "max_tokens", "stream", "temperature", "top_p", "tools", "tool_choice", "stream_options"];
const TOOL_KEYS = ["name", "description", "input_schema", "eager_input_streaming", "cache_control"];
function clean(provider, b) {
  const out = {}; for (const k of provider === "anthropic" ? ANTHROPIC_KEYS : OPENAI_KEYS) if (b[k] !== undefined) out[k] = b[k];
  if (Array.isArray(out.tools)) out.tools = provider === "anthropic"
    ? out.tools.filter((t) => t && !t.type).slice(0, 32).map((t) => Object.fromEntries(TOOL_KEYS.filter((k) => t[k] !== undefined).map((k) => [k, t[k]])))   // client tools only, no server tools
    : out.tools.filter((t) => t?.type === "function").slice(0, 32);
  else delete out.tools;
  return out;
}
const betas = (req) => String(req.headers["anthropic-beta"] || "").split(",").map((x) => x.trim()).filter((x) => /^fine-grained-tool-streaming-[0-9-]+$/.test(x)).join(",");

async function shared(req, res, provider) {
  if (req.method !== "POST") return send(res, 405, { error: "method" });
  if (!KEYS[provider]) return send(res, 503, { error: "shared_off", message: `The shared ${provider} key isn't configured on this server.` });
  const bufs = []; let n = 0; for await (const c of req) { bufs.push(c); n += c.length; if (n > LIMITS.bodyChars) return send(res, 413, { error: "too_large", message: "This conversation is too big for the shared key. /clear starts a new one, or use your own key." }); }
  const raw = Buffer.concat(bufs).toString("utf8");
  if (!/^application\/json/.test(req.headers["content-type"] || "")) return send(res, 415, { error: "content_type", message: "Send JSON." });   // blocks simple cross-site form posts
  let body; try { body = JSON.parse(raw); } catch { return send(res, 400, { error: "bad_json" }); }
  if (body.model !== MODELS[provider]) return send(res, 400, { error: "model", message: `The shared key only runs ${MODELS[provider]}.` });
  body = clean(provider, body);   // only plain chat fields: no server tools, MCP servers, betas or multiplied outputs
  body.max_tokens = Math.min(Number(body.max_tokens) || LIMITS.maxTokens, LIMITS.maxTokens);
  const pass = await plans.sharedLimit(req);   // Pro / Team agent pass: higher limit, counted per plan
  const [over, undo] = pass ? take(pass.who, raw.length, { perDay: pass.perDay, chars: pass.chars, plan: true }) : take(personOf(req), raw.length);   // free: per IP (IPv6: per /64)
  if (over) return send(res, 429, { type: "error", error: { type: "rate_limit_error", message: over }, message: over });
  const headers = provider === "anthropic"
    ? { "content-type": "application/json", "x-api-key": KEYS.anthropic, "anthropic-version": "2023-06-01", ...(betas(req) ? { "anthropic-beta": betas(req) } : {}) }
    : { "content-type": "application/json", authorization: `Bearer ${KEYS.nvidia}` };
  const stop = new AbortController(); res.on("close", () => { if (!res.writableFinished) stop.abort(); });   // client gone: stop the paid upstream call too
  let up;
  try { up = await fetch(UPSTREAM[provider], { method: "POST", headers, body: JSON.stringify(body), signal: stop.signal }); }
  catch { if (!stop.signal.aborted) undo(); return send(res, 502, { error: "upstream", message: `Can't reach ${provider} right now.` }); }
  if (up.status >= 500 || up.status === 429) undo();   // their outage or their rate limit: don't count it against the user
  res.writeHead(up.status, { "content-type": up.headers.get("content-type") || "application/json", "cache-control": "no-store" });
  if (!up.body) return res.end();
  try { for await (const chunk of up.body) { if (!res.write(chunk)) await new Promise((r) => { const done = () => { res.off("drain", done); res.off("close", done); r(); }; res.on("drain", done); res.on("close", done); }); } } catch { /* upstream dropped or client left */ }
  res.end();
}

function file(res, path, extra = {}) {
  if (!existsSync(path) || !statSync(path).isFile()) return false;
  const size = statSync(path).size, type = TYPES[extname(path)] || "application/octet-stream";
  const m = /^bytes=(\d*)-(\d*)$/.exec(res.req?.headers.range || "");   // byte ranges, so Safari can play the videos
  if (m && (m[1] || m[2])) {
    let a = m[1] ? +m[1] : size - +m[2], b = m[1] && m[2] ? +m[2] : size - 1; b = Math.min(b, size - 1);
    if (a > b || a >= size) { res.writeHead(416, { "content-range": `bytes */${size}` }); res.end(); return true; }
    res.writeHead(206, { "content-type": type, "content-length": b - a + 1, "content-range": `bytes ${a}-${b}/${size}`, "accept-ranges": "bytes", ...extra });
    createReadStream(path, { start: a, end: b }).pipe(res); return true;
  }
  res.writeHead(200, { "content-type": type, "content-length": size, "accept-ranges": "bytes", ...extra });
  createReadStream(path).pipe(res); return true;
}

process.on("unhandledRejection", (e) => console.error("unhandled:", e?.message || e));
http.createServer(async (req, res) => {
  try { await route(req, res); }
  catch (e) { console.error("request failed:", e?.message || e); if (!res.headersSent) { res.writeHead(400, { "content-type": "text/plain" }); } res.end(); }
}).listen(PORT, HOST, () => (plans.start(), console.log(`site on http://${HOST}:${PORT}  shared providers: ${Object.keys(KEYS).filter((k) => KEYS[k]).join(", ") || "none"}`)));

async function route(req, res) {
  const url = new URL(req.url, "http://x"), p = decodeURIComponent(url.pathname);   // a bad %-escape throws and becomes a 400 above
  res.setHeader("x-content-type-options", "nosniff");
  res.setHeader("x-frame-options", "DENY"); res.setHeader("referrer-policy", "no-referrer");   // the wallet must never be framed
  if (process.env.NODE_ENV === "production") res.setHeader("strict-transport-security", "max-age=31536000");   // HTTPS only (nginx terminates TLS)
  if (p === "/api/shared/anthropic/v1/messages") return shared(req, res, "anthropic");
  if (p === "/api/shared/nvidia/v1/chat/completions") return shared(req, res, "nvidia");
  if (p === "/api/plans" || p.startsWith("/api/plans/") || p === "/api/relay" || p === "/api/alerts" || p === "/api/pass/check") return plans.handle(req, res, url);
  if (p === "/api/shared/status") { fresh(); return send(res, 200, { day: usage.day, usedGlobal: usage.global, limits: LIMITS, providers: Object.keys(KEYS).filter((k) => KEYS[k]) }); }
  if (p === "/install.sh" || p === "/install.ps1") {
    const t = readFileSync(join(ROOT, "release", p.slice(1)), "utf8").replaceAll("__ORIGIN__", process.env.PUBLIC_URL || (/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host || "") ? `http://${req.headers.host}` : "https://PUBLIC_URL-not-set.invalid"));   // never trust a Host header in production
    res.writeHead(200, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" }); return res.end(t);
  }
  if (p.startsWith("/release/")) { const f = normalize(join(REL, p.slice(9))); if (f.startsWith(REL + sep) && file(res, f, { "content-disposition": `attachment; filename="${p.slice(9)}"` })) return; }
  const rel = p === "/" ? "/index.html" : p.endsWith("/") ? p + "index.html" : p;
  const f = normalize(join(SITE, rel));
  if (f.startsWith(SITE + sep) && (file(res, f) || file(res, f + ".html"))) return;
  res.writeHead(404, { "content-type": "text/html; charset=utf-8" }); res.end(existsSync(join(SITE, "index.html")) ? `<p style="font-family:sans-serif">Not found. <a href="/">Home</a></p>` : "Not found");
}
