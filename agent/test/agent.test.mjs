// Drives the CLI against mock model servers: one OpenAI-compatible (custom provider) and one speaking the
// Anthropic streaming protocol (through the SDK with a base URL). Checks tool calls, approvals, folder confinement.
import http from "node:http";
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";

const proj = mkdtempSync(join(tmpdir(), "pqv-proj-")), home = mkdtempSync(join(tmpdir(), "pqv-home-"));
writeFileSync(join(proj, "index.html"), "<h1>Hello</h1>\n");
const seen = [];

// --- OpenAI-compatible mock: step 1 lists files, step 2 edits, step 3 tries to escape, step 4 answers.
let oaStep = 0;
const sse = (res, chunks) => { res.writeHead(200, { "content-type": "text/event-stream" }); for (const c of chunks) res.write(`data: ${JSON.stringify(c)}\n\n`); res.end("data: [DONE]\n\n"); };
const tc = (name, args) => ({ choices: [{ delta: { tool_calls: [{ index: 0, id: `c${oaStep}`, function: { name, arguments: JSON.stringify(args) } }] }, finish_reason: "tool_calls" }] });
const oa = http.createServer((req, res) => { let b = ""; req.on("data", (d) => (b += d)); req.on("end", () => {
  if (req.url.endsWith("/models")) { res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify({ data: [{ id: "mock-1" }] })); }
  const body = JSON.parse(b); seen.push(body.messages.at(-1)); oaStep++;
  if (oaStep === 1) return sse(res, [tc("list_files", {})]);
  if (oaStep === 2) return sse(res, [tc("edit_file", { path: "index.html", old: "Hello", new: "Hello, vault" })]);
  if (oaStep === 3) return sse(res, [tc("read_file", { path: "../../../../etc/passwd" })]);
  return sse(res, [{ choices: [{ delta: { content: "Done: edited index.html." }, finish_reason: "stop" }] }]);
}); });

// --- Anthropic mock (streaming events) for one tool call then text.
let anStep = 0;
const an = http.createServer((req, res) => { let b = ""; req.on("data", (d) => (b += d)); req.on("end", () => {
  anStep++; const ev = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
  res.writeHead(200, { "content-type": "text/event-stream" });
  const usage = { input_tokens: 10, output_tokens: 5 };
  ev("message_start", { message: { id: "m1", type: "message", role: "assistant", model: "claude-opus-5-5", content: [], stop_reason: null, stop_sequence: null, usage } });
  if (anStep === 1) {
    ev("content_block_start", { index: 0, content_block: { type: "tool_use", id: "tu1", name: "read_file", input: {} } });
    ev("content_block_delta", { index: 0, delta: { type: "input_json_delta", partial_json: JSON.stringify({ path: "index.html" }) } });
    ev("content_block_stop", { index: 0 }); ev("message_delta", { delta: { stop_reason: "tool_use", stop_sequence: null }, usage: { output_tokens: 5 } });
  } else {
    const body = JSON.parse(b); seen.push(body.messages.at(-1));
    ev("content_block_start", { index: 0, content_block: { type: "text", text: "" } });
    ev("content_block_delta", { index: 0, delta: { type: "text_delta", text: "The page says Hello, vault." } });
    ev("content_block_stop", { index: 0 }); ev("message_delta", { delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 5 } });
  }
  ev("message_stop", {}); res.end();
}); });

await new Promise((r) => oa.listen(0, "127.0.0.1", r)); await new Promise((r) => an.listen(0, "127.0.0.1", r));
const env = { ...process.env, HOME: home, USERPROFILE: home, LOCALAPPDATA: home, NO_COLOR: "1", KAEON_SHARED_URL: `http://127.0.0.1:${an.address().port}` };
for (const k of ["ANTHROPIC_API_KEY", "NVIDIA_API_KEY", "OPENAI_API_KEY", "GEMINI_API_KEY", "OPENROUTER_API_KEY"]) delete env[k];
const cli = new URL("../src/cli.mjs", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
function run(lines) { return new Promise((done) => {
  const p = process.env.CLI_BIN ? spawn(process.env.CLI_BIN, [], { cwd: proj, env }) : spawn(process.execPath, [cli], { cwd: proj, env }); let out = ""; p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (out += d));
  let i = 0; const feed = setInterval(() => { if (i < lines.length) p.stdin.write(lines[i++] + "\n"); else { clearInterval(feed); setTimeout(() => p.stdin.end(), 4000); } }, 700);
  p.on("close", () => done(out)); }); }

// 1) custom OpenAI-compatible provider: list, edit (approve with y), escape attempt refused, final text
let out = await run([`/providers custom http://127.0.0.1:${oa.address().port}`, "/model custom:mock-1", "change the heading", "y"]);
assert.match(out, /Model set to custom:mock-1/);
assert.match(out, /\+ <h1>Hello, vault<\/h1>/, "diff shown");
assert.equal(readFileSync(join(proj, "index.html"), "utf8"), "<h1>Hello, vault</h1>\n", "edit applied after y");
const escape = seen.find((m) => m.role === "tool" && /outside the project folder/.test(m.content));
assert.ok(escape, "path outside the project refused");
assert.match(out, /Done: edited index.html\./);

// 2) Anthropic over the shared URL (SDK with base URL): tool_use read_file, then text
out = await run(["/model anthropic:claude-opus-5-5", "what does the page say?"]);
assert.match(out, /The page says Hello, vault\./);
const tr = seen.find((m) => Array.isArray(m.content) && m.content[0]?.type === "tool_result");
assert.ok(tr && /Hello, vault/.test(tr.content[0].content), "tool_result sent back to Anthropic");

// 3) a declined command does not run
const marker = join(proj, "made-by-command.txt");
oaStep = 0;
const oa2 = http.createServer((req, res) => { let b = ""; req.on("data", (d) => (b += d)); req.on("end", () => { oaStep++;
  if (oaStep === 1) return sse(res, [{ choices: [{ delta: { tool_calls: [{ index: 0, id: "x1", function: { name: "run_command", arguments: JSON.stringify({ command: "echo hi > made-by-command.txt" }) } }] }, finish_reason: "tool_calls" }] }]);
  return sse(res, [{ choices: [{ delta: { content: "ok" }, finish_reason: "stop" }] }]); }); });
await new Promise((r) => oa2.listen(0, "127.0.0.1", r));
out = await run([`/providers custom http://127.0.0.1:${oa2.address().port}`, "/model custom:mock-1", "make a file", "n"]);
assert.ok(!existsSync(marker), "declined command did not run");
const cfgFile = join(home, "Kaeon", "config.json"), cfgUnix = join(home, ".kaeon", "config.json");
assert.ok(existsSync(cfgFile) || existsSync(cfgUnix), "config saved");
console.log("agent tests passed");
oa.close(); an.close(); oa2.close();
