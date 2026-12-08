// Settings, saved keys and session logs. Kept in ~/.kaeon (Windows: %LOCALAPPDATA%\Kaeon), readable only by you.
import { mkdirSync, readFileSync, writeFileSync, appendFileSync, chmodSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

export const BRAND = process.env.KAEON_BRAND || (typeof __BRAND__ !== "undefined" ? __BRAND__ : "Kaeon"); // __BRAND__ is set when bundling
export const CLI = BRAND.toLowerCase();
export const SHARED_URL = process.env.KAEON_SHARED_URL || (typeof __SHARED_URL__ !== "undefined" ? __SHARED_URL__ : "https://kaeon.run");
export const DIR = process.platform === "win32" ? join(process.env.LOCALAPPDATA || join(homedir(), "AppData", "Local"), BRAND) : join(homedir(), `.${CLI}`);
const FILE = join(DIR, "config.json");

export const ENV_KEYS = { anthropic: "ANTHROPIC_API_KEY", gemini: "GEMINI_API_KEY", nvidia: "NVIDIA_API_KEY", openai: "OPENAI_API_KEY", openrouter: "OPENROUTER_API_KEY" };

export function load() {
  let c = {};
  try { c = JSON.parse(readFileSync(FILE, "utf8")); } catch { /* first run */ }
  c.keys ||= {}; c.clientId ||= randomUUID(); c.auto ??= false;
  return c;
}
export function save(c) {
  mkdirSync(DIR, { recursive: true });
  writeFileSync(FILE, JSON.stringify(c, null, 2), { mode: 0o600 });
  if (process.platform !== "win32") try { chmodSync(FILE, 0o600); } catch { /* best effort */ }
}
/** Environment variable wins over a saved key. */
export const keyFor = (c, provider) => process.env[ENV_KEYS[provider]] || c.keys[provider] || null;

let sessionFile = null;
export function logEvent(c, ev) {
  try {
    if (!sessionFile) { mkdirSync(join(DIR, "sessions"), { recursive: true }); sessionFile = join(DIR, "sessions", `${new Date().toISOString().replace(/[:.]/g, "-")}.jsonl`); }
    let line = JSON.stringify({ t: Date.now(), ...ev });
    for (const k of [...Object.values(c.keys || {}), c.pass, process.env.KAEON_PASS]) if (k) line = line.split(k).join("[key removed]"); // keys and the agent pass never reach the log
    for (const v of Object.values(ENV_KEYS)) if (process.env[v]) line = line.split(process.env[v]).join("[key removed]");
    appendFileSync(sessionFile, line + "\n");
  } catch { /* logging must never break the agent */ }
}
export const exists = existsSync;
