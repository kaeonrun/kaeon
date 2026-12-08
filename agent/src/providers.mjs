// Model providers. Anthropic goes through the official SDK; everything else speaks the OpenAI-compatible
// chat API (Gemini's OpenAI endpoint, NVIDIA, OpenAI, OpenRouter, Ollama, any custom server).
// The conversation is kept in one neutral shape and converted for each call, so a fallback can switch provider.
import Anthropic from "@anthropic-ai/sdk";
import { TOOL_DEFS } from "./tools.mjs";
import { keyFor, SHARED_URL } from "./config.mjs";

export const PROVIDERS = {
  anthropic: { label: "Anthropic", kind: "anthropic", def: "claude-opus-5-5", shared: true },
  gemini: { label: "Google Gemini", kind: "openai", base: "https://generativelanguage.googleapis.com/v1beta/openai" },
  nvidia: { label: "NVIDIA", kind: "openai", base: "https://integrate.api.nvidia.com/v1", def: "nvidia/nemotron-3.5-super-vl-120b-a12b", shared: true },
  openai: { label: "OpenAI", kind: "openai", base: "https://api.openai.com/v1" },
  openrouter: { label: "OpenRouter", kind: "openai", base: "https://openrouter.ai/api/v1" },
  ollama: { label: "Ollama (on this computer)", kind: "openai", base: "http://localhost:11434/v1", local: true },
  custom: { label: "Custom (OpenAI-compatible server)", kind: "openai", local: true },
};

export class ProviderError extends Error { constructor(kind, message, status) { super(message); this.kind = kind; this.status = status; } }

/** How to reach a provider right now: own key, shared key, local, or not at all. */
export function access(cfg, p) {
  const P = PROVIDERS[p]; if (!P) return { ok: false, why: `Unknown provider ${p}.` };
  const key = keyFor(cfg, p);
  if (p === "custom") return cfg.customUrl ? { ok: true, base: cfg.customUrl, key: cfg.keys.custom || null, mode: "custom" } : { ok: false, why: "no server set: /providers custom <url>" };
  if (P.local) return { ok: true, base: P.base, key: null, mode: "local" };
  if (key) return { ok: true, base: P.base, key, mode: "own" };
  if (P.shared) return { ok: true, base: p === "anthropic" ? `${SHARED_URL}/api/shared/anthropic` : `${SHARED_URL}/api/shared/nvidia/v1`, key: "shared", mode: "shared" };
  return { ok: false, why: `no key: /key ${p} <key> or set ${p.toUpperCase()}_API_KEY` };
}

export async function listModels(cfg, p) {
  const a = access(cfg, p); if (!a.ok) throw new ProviderError("no_key", a.why);
  if (a.mode === "shared") return [PROVIDERS[p].def];
  if (PROVIDERS[p].kind === "anthropic") { const c = new Anthropic({ apiKey: a.key }); const out = []; for await (const m of c.models.list()) out.push(m.id); return out; }
  const r = await fetch(`${a.base}/models`, { headers: a.key ? { authorization: `Bearer ${a.key}` } : {} }).catch(() => null);
  if (!r) throw new ProviderError("unreachable", p === "ollama" ? "Ollama isn't running at http://localhost:11434. Start it with: ollama serve" : `Can't reach ${a.base}.`);
  if (r.status === 401 || r.status === 403) throw new ProviderError("bad_key", `Key for ${p} was refused.`, r.status);
  const j = await r.json().catch(() => ({})); return (j.data || j.models || []).map((m) => (m.id || m.name || "").replace(/^models\//, "")).filter(Boolean);
}

const classify = (status, msg = "") => {
  if (status === 401 || status === 403) return "bad_key";
  if (status === 402 || /credit|quota|billing|insufficient/i.test(msg)) return "no_credit";
  if (status === 429) return /shared_limit/.test(msg) ? "shared_limit" : "rate_limited";
  if (status === 529 || status >= 500 || /overloaded/i.test(msg)) return "overloaded";
  if (status === 400 && /tool|function/i.test(msg)) return "no_tools";
  return "error";
};

// ------------------------------------------------------------------ Anthropic
function toAnthropic(msgs) {
  const out = [];
  for (const m of msgs) {
    if (m.role === "user") out.push({ role: "user", content: m.text });
    else if (m.role === "assistant") out.push({ role: "assistant", content: m.anthropic || [...(m.text ? [{ type: "text", text: m.text }] : []), ...m.toolCalls.map((t) => ({ type: "tool_use", id: t.id, name: t.name, input: t.input }))] });
    else out.push({ role: "user", content: m.results.map((r) => ({ type: "tool_result", tool_use_id: r.id, content: r.output, ...(r.error ? { is_error: true } : {}) })) });
  }
  return out;
}
async function callAnthropic(cfg, a, model, system, msgs, { signal, onText, tools }) {
  const client = new Anthropic({ apiKey: a.key, ...(a.mode === "shared" ? { baseURL: a.base, defaultHeaders: { "x-client-id": cfg.clientId, ...((process.env.KAEON_PASS || cfg.pass) ? { "x-kaeon-pass": process.env.KAEON_PASS || cfg.pass } : {}) } } : {}), maxRetries: 2 });
  try {
    const stream = client.messages.stream({ model, max_tokens: a.mode === "shared" ? 8192 : 16000, system, messages: toAnthropic(msgs),
      ...(tools ? { tools: TOOL_DEFS.map((t) => ({ ...t, eager_input_streaming: true })) } : {}) }, { signal });
    stream.on("text", (d) => onText(d));
    const msg = await stream.finalMessage();
    const toolCalls = msg.content.filter((b) => b.type === "tool_use").map((b) => ({ id: b.id, name: b.name, input: b.input }));
    const text = msg.content.filter((b) => b.type === "text").map((b) => b.text).join("");
    return { text, toolCalls, stop: msg.stop_reason, anthropic: msg.content, stopDetails: msg.stop_details };
  } catch (e) {
    if (e instanceof Anthropic.APIUserAbortError) throw new ProviderError("aborted", "Stopped.");
    if (e instanceof Anthropic.APIError) { let body = ""; try { body = JSON.stringify(e.error); } catch { /* none */ } throw new ProviderError(classify(e.status, `${e.message} ${body}`), e.error?.message || e.message, e.status); }
    throw new ProviderError("unreachable", e.message);
  }
}

// ------------------------------------------------------------------ OpenAI-compatible
function toOpenAI(system, msgs) {
  const out = [{ role: "system", content: system }];
  for (const m of msgs) {
    if (m.role === "user") out.push({ role: "user", content: m.text });
    else if (m.role === "assistant") out.push({ role: "assistant", content: m.text || "", ...(m.toolCalls.length ? { tool_calls: m.toolCalls.map((t) => ({ id: t.id, type: "function", function: { name: t.name, arguments: JSON.stringify(t.input) } })) } : {}) });
    else for (const r of m.results) out.push({ role: "tool", tool_call_id: r.id, content: r.output });
  }
  return out;
}
async function callOpenAI(cfg, a, model, system, msgs, { signal, onText, tools }) {
  const body = { model, stream: true, max_tokens: a.mode === "shared" ? 8192 : 16000, messages: toOpenAI(system, msgs),
    ...(tools ? { tools: TOOL_DEFS.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.input_schema } })) } : {}) };
  const headers = { "content-type": "application/json", ...(a.key ? { authorization: `Bearer ${a.key}` } : {}), ...(a.mode === "shared" ? { "x-client-id": cfg.clientId, ...((process.env.KAEON_PASS || cfg.pass) ? { "x-kaeon-pass": process.env.KAEON_PASS || cfg.pass } : {}) } : {}) };
  let r;
  try { r = await fetch(`${a.base}/chat/completions`, { method: "POST", headers, body: JSON.stringify(body), signal }); }
  catch (e) { if (signal?.aborted) throw new ProviderError("aborted", "Stopped."); throw new ProviderError("unreachable", a.base.includes("11434") ? "Ollama isn't running at http://localhost:11434. Start it with: ollama serve" : `Can't reach ${a.base}: ${e.message}`); }
  if (!r.ok) { const t = await r.text().catch(() => ""); let m = t; try { const j = JSON.parse(t); m = j.message || j.error?.message || (typeof j.error === "string" ? j.error : t); } catch { /* raw */ } throw new ProviderError(classify(r.status, t), String(m).slice(0, 400), r.status); }
  let text = "", stop = null; const calls = [];
  const dec = new TextDecoder(); let buf = "";
  try {
    for await (const chunk of r.body) {
      buf += dec.decode(chunk, { stream: true });
      let nl; while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
        if (!line.startsWith("data:")) continue; const data = line.slice(5).trim(); if (data === "[DONE]") continue;
        let j; try { j = JSON.parse(data); } catch { continue; }
        const ch = j.choices?.[0]; if (!ch) continue;
        if (ch.delta?.content) { text += ch.delta.content; onText(ch.delta.content); }
        for (const tc of ch.delta?.tool_calls || []) { const k = tc.index ?? 0; calls[k] ||= { id: tc.id || `call_${k}_${Date.now()}`, name: "", args: "" };
          if (tc.id) calls[k].id = tc.id; if (tc.function?.name) calls[k].name += tc.function.name; if (tc.function?.arguments) calls[k].args += tc.function.arguments; }
        if (ch.finish_reason) stop = ch.finish_reason;
      }
    }
  } catch (e) { if (signal?.aborted) throw new ProviderError("aborted", "Stopped."); throw e; }
  const toolCalls = calls.filter(Boolean).map((c) => { let input = null; try { input = c.args ? JSON.parse(c.args) : {}; } catch { input = null; } return { id: c.id, name: c.name, input, badJson: input === null }; });
  return { text, toolCalls, stop: stop === "length" ? "max_tokens" : stop === "tool_calls" ? "tool_use" : "end_turn" };
}

/** One model turn. model is "provider:model". */
export async function turn(cfg, model, system, msgs, opts) {
  const i = model.indexOf(":"), p = model.slice(0, i), m = model.slice(i + 1);
  const a = access(cfg, p); if (!a.ok) throw new ProviderError("no_key", a.why);
  return PROVIDERS[p].kind === "anthropic" ? callAnthropic(cfg, a, m, system, msgs, opts) : callOpenAI(cfg, a, m, system, msgs, opts);
}
