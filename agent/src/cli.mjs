#!/usr/bin/env node
// Terminal agent. `kaeon` in a project folder starts a conversation; `kaeon "do X"` runs one prompt;
// `kaeon wallet` opens the wallet. Nothing is sent anywhere until a model is chosen and a prompt typed.
import readline from "node:readline";
import { spawn } from "node:child_process";
import { join } from "node:path";
import { homedir, platform } from "node:os";
import { load, save, keyFor, logEvent, BRAND, CLI, DIR, ENV_KEYS, exists, SHARED_URL } from "./config.mjs";
import { PROVIDERS, access, listModels, turn, ProviderError } from "./providers.mjs";
import { Workspace, validate, plain } from "./tools.mjs";
import { color } from "./ui.mjs";

const VERSION = "0.1.0";
const args = process.argv.slice(2);

if (args[0] === "--version" || args[0] === "-v") { console.log(`${CLI} ${VERSION}`); process.exit(0); }
if (args[0] === "wallet") {
  const file = process.env.KAEON_WALLET || (platform() === "win32" ? join(DIR, `${BRAND}.html`) : join(homedir(), BRAND, `${BRAND}.html`));
  if (!exists(file)) { console.error(`The wallet isn't installed at ${file}. Run the install command again, or open it in the browser.`); process.exit(1); }
  const [cmd, a] = platform() === "win32" ? ["cmd", ["/c", "start", "", file]] : platform() === "darwin" ? ["open", [file]] : ["xdg-open", [file]];
  spawn(cmd, a, { detached: true, stdio: "ignore" }).unref(); console.log(`Opening ${file}`); process.exit(0);
}

const cfg = load();
let autoThisSession = false;   // /auto never outlives the session, so it can't silently carry over to another project
const settings = { get auto() { return autoThisSession; }, set auto(v) { autoThisSession = !!v; }, persist: () => {} };
const pickDefault = () => {
  if (cfg.model) return cfg.model;
  if (keyFor(cfg, "anthropic")) return "anthropic:claude-opus-5-5";
  return `nvidia:${PROVIDERS.nvidia.def}`; // no key at all: the shared NVIDIA model
};
let model = pickDefault();
let messages = [];

const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY });
let pending = null; // resolver for an approval question
const ask = (q) => new Promise((res) => { pending = res; rl.setPrompt(color.yellow(`${q} `)); rl.prompt(); });
const say = (s = "") => console.log(s);

const SYSTEM = () => `You are ${BRAND}, a coding agent working in a terminal on the user's computer.
Project folder: ${process.cwd()} (you may only read and change files inside it). OS: ${platform()}. Shell: ${platform() === "win32" ? "PowerShell" : "sh"}.
Work in small, verifiable steps: look at the files before changing them, prefer edit_file for small changes, run tests or the app when you can.
The user approves every file change and every command; if they decline, adjust instead of retrying the same thing.
Be brief in prose. When you finish, say what you changed and how you checked it.`;

function help() {
  say(`${color.bold("Commands")}
  /model                  show the model; /model <provider> or /model <provider>:<model> to change it
  /providers              list providers and which have a key; /providers custom <url> sets your own server
  /fallback <p>:<model>   model to use when the main one is overloaded, rate limited or out of credit; /fallback off
  /key <provider> <key>   save a key on this computer (an environment variable wins over it)
  /pass <pass>            use a Pro or Team agent pass from the wallet: a higher shared-key limit (/pass off removes it)
  /auto on | off          apply file changes without asking, this session only (commands always ask)
  /clear                  start a new conversation
  /help, /exit
  Ctrl+C stops the current step; Ctrl+C at an empty prompt quits.`);
}

async function providers(argv) {
  if (argv[0] === "custom" && argv[1]) { cfg.customUrl = argv[1].replace(/\/$/, ""); save(cfg); return say(`Custom server set: ${cfg.customUrl}`); }
  for (const [p, P] of Object.entries(PROVIDERS)) {
    const a = access(cfg, p);
    const state = !a.ok ? color.dim(a.why) : a.mode === "own" ? color.green("your key") : a.mode === "shared" ? color.cyan(`shared key (${P.def} only, limited per day); yours: /key ${p} <key>`) : a.mode === "custom" ? color.green(cfg.customUrl) : color.dim("no key needed");
    say(`  ${p.padEnd(11)} ${P.label.padEnd(34)} ${state}`);
  }
}

async function setModel(arg) {
  if (!arg) return say(`Model: ${color.bold(model)}${cfg.fallback ? `  (fallback ${cfg.fallback})` : ""}`);
  if (arg.includes(":")) { model = arg; cfg.model = model; save(cfg); return say(`Model set to ${model}.`); }
  if (!PROVIDERS[arg]) return say(color.red(`Unknown provider ${arg}. Try /providers.`));
  try {
    const list = await listModels(cfg, arg);
    if (!list.length) return say(color.red(`${arg} returned no models.`));
    const pick = PROVIDERS[arg].def && list.includes(PROVIDERS[arg].def) ? PROVIDERS[arg].def : list[0];
    model = `${arg}:${pick}`; cfg.model = model; save(cfg);
    say(`Model set to ${color.bold(model)}. Available: ${list.slice(0, 25).join(", ")}${list.length > 25 ? ` … (${list.length})` : ""}`);
  } catch (e) { say(color.red(e.message)); }
}

const SWITCHABLE = new Set(["overloaded", "rate_limited", "no_credit"]);
let current = null; // AbortController for the running step

async function runTurn(text) {
  messages.push({ role: "user", text });
  logEvent(cfg, { kind: "user", text, model });
  let useTools = true;
  for (let step = 0; step < 60; step++) {
    current = new AbortController();
    let res, m = model;
    process.stdout.write("\n");
    try {
      try { res = await turn(cfg, m, SYSTEM(), messages, { signal: current.signal, onText: (d) => process.stdout.write(plain(d)), tools: useTools }); }
      catch (e) {
        if (e instanceof ProviderError && SWITCHABLE.has(e.kind) && cfg.fallback && cfg.fallback !== m) {
          say(color.yellow(`\n${m} is ${e.kind.replace("_", " ")}; switching to the fallback ${cfg.fallback}.`)); m = cfg.fallback;
          res = await turn(cfg, m, SYSTEM(), messages, { signal: current.signal, onText: (d) => process.stdout.write(plain(d)), tools: useTools });
        } else if (e instanceof ProviderError && e.kind === "no_tools" && useTools) {
          say(color.yellow("\nThis model can't call tools, so it can chat but can't read or change files.")); useTools = false; step--; continue;
        } else throw e;
      }
    } catch (e) {
      messages.pop();
      if (e instanceof ProviderError) {
        if (e.kind === "aborted") return say(color.dim("\n(stopped)"));
        if (e.kind === "shared_limit") return say(color.red(`\n${e.message}\nAdd your own key with /key, or wait for the next day (UTC). /clear helps if the conversation is too big.`));
        if (e.kind === "bad_key") return say(color.red(`\nKey for ${m.split(":")[0]} was refused. Set it again with /key ${m.split(":")[0]} <key>, or check ${ENV_KEYS[m.split(":")[0]] || "the environment variable"}.`));
        return say(color.red(`\n${e.message}`));
      }
      return say(color.red(`\n${e.message}`));
    } finally { current = null; }

    messages.push({ role: "assistant", text: res.text, toolCalls: res.toolCalls, anthropic: res.anthropic });
    logEvent(cfg, { kind: "assistant", model: m, text: res.text, tools: res.toolCalls.map((t) => t.name) });
    if (res.stop === "refusal") return say(color.yellow(`\nThe model declined this request.${res.stopDetails?.explanation ? ` ${res.stopDetails.explanation}` : ""}`));
    if (!res.toolCalls.length) { if (res.stop === "max_tokens") say(color.yellow("\n(the reply hit the output limit)")); say(""); return; }
    if (res.stop === "max_tokens") { messages.pop(); return say(color.yellow("\nThe reply was cut off mid-tool-call; nothing was run. Ask again, more narrowly.")); }

    const results = [];
    for (const tc of res.toolCalls) {
      const bad = tc.badJson ? "The tool input was not valid JSON." : validate(tc.name, tc.input);
      if (bad) { results.push({ id: tc.id, name: tc.name, output: `INVALID_INPUT: ${bad}`, error: true }); continue; }
      say(color.violet(`\n• ${tc.name}`) + color.dim(` ${plain(String(tc.input.path || tc.input.pattern || tc.input.command || "")).slice(0, 120)}`));
      current = new AbortController();
      let output, error = false;
      try { output = await new Workspace(process.cwd(), ask, settings).run(tc.name, tc.input, current.signal); }
      catch (e) { output = e.message; error = true; }
      finally { current = null; }
      results.push({ id: tc.id, name: tc.name, output: String(output), error });
      logEvent(cfg, { kind: "tool", name: tc.name, ok: !error });
    }
    messages.push({ role: "tool", results });
  }
  say(color.yellow("\nStopped after 60 steps. Say continue to keep going."));
}

async function handle(line) {
  const t = line.trim(); if (!t) return;
  if (!t.startsWith("/")) return runTurn(t);
  const [cmd, ...rest] = t.slice(1).split(/\s+/);
  switch (cmd) {
    case "help": return help();
    case "exit": case "quit": process.exit(0);
    case "clear": messages = []; return say("New conversation.");
    case "model": return setModel(rest[0]);
    case "providers": return providers(rest);
    case "fallback": if (!rest[0]) return say(`Fallback: ${cfg.fallback || "none"}`); cfg.fallback = rest[0] === "off" ? null : rest[0]; save(cfg); return say(cfg.fallback ? `Fallback set to ${cfg.fallback}.` : "Fallback off.");
    case "pass": { const v = rest[0]; if (!v) return say(cfg.pass || process.env.KAEON_PASS ? "An agent pass is set. /pass off removes it." : "No agent pass. Make one in the wallet (Plan card), then /pass <pass>.");
      if (v === "off") { delete cfg.pass; save(cfg); return say("Agent pass removed."); }
      try { const r = await fetch(`${SHARED_URL}/api/pass/check`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pass: v }) }); const j = await r.json();
        if (!r.ok) return say(color.red(j.message || "That pass was refused.")); cfg.pass = v; save(cfg); return say(color.green(`Pass saved: ${j.plan} plan, ${j.perDay} shared requests a day.`)); }
      catch { return say(color.red("Couldn't reach the server to check the pass.")); } }
    case "key": { const [p, k] = rest; if (!PROVIDERS[p] || !k) return say("Usage: /key <provider> <key>"); cfg.keys[p] = k; save(cfg); return say(`Key for ${p} saved on this computer.${process.env[ENV_KEYS[p]] ? ` Note: ${ENV_KEYS[p]} is set and wins over it.` : ""}`); }
    case "auto": autoThisSession = rest[0] === "on"; return say(autoThisSession ? "File changes apply without asking for this session (commands, and files that can run code, still ask)." : "File changes ask again.");
    default: return say(`Unknown command /${cmd}. Try /help.`);
  }
}

// ------------------------------------------------------------------ main loop
rl.on("SIGINT", () => {
  if (pending) { const r = pending; pending = null; r("n"); return; }
  if (current) { current.abort(); return; }
  if (rl.line) { rl.write(null, { ctrl: true, name: "u" }); rl.prompt(); return; }
  process.exit(0);
});
let busy = false;
rl.on("line", async (line) => {
  if (pending) { const r = pending; pending = null; r((line.trim()[0] || "n").toLowerCase()); return; }
  if (busy) return; // typed while a step runs: ignored
  busy = true; rl.pause();
  try { await handle(line); } finally { busy = false; rl.resume(); rl.setPrompt(color.cyan("› ")); rl.prompt(); }
});
rl.on("close", () => process.exit(0));

(async () => {
  if (args.length) { rl.pause(); await handle(args.join(" ")); process.exit(0); }
  say(`${color.bold(BRAND)} ${color.dim(VERSION)} in ${process.cwd()}`);
  say(color.dim(`Model ${model}. Type /help for commands, /providers to see keys.`));
  if (!cfg.seen) { await providers([]); cfg.seen = true; save(cfg); }
  rl.setPrompt(color.cyan("› ")); rl.prompt();
})();
