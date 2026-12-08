// The agent's tools. Files are confined to the folder the agent started in (links included); every write or
// edit shows a diff and asks unless /auto is on (files that can run code always ask, and .git can't be written);
// every command asks, always, and stops after 120 seconds.
import { readFileSync, writeFileSync, readdirSync, statSync, mkdirSync, realpathSync, existsSync, lstatSync } from "node:fs";
const realNative = (p) => (realpathSync.native || realpathSync)(p);
import { resolve, relative, dirname, join, isAbsolute, sep } from "node:path";
import { spawn } from "node:child_process";
import { diffLines, color } from "./ui.mjs";

const MAX = 30_000;
const cut = (s) => (s.length > MAX ? s.slice(0, MAX) + `\n[cut: ${s.length - MAX} more characters]` : s);
const SKIP = new Set(["node_modules", ".git", "dist", "build", ".next", "__pycache__", ".venv"]);

export const TOOL_DEFS = [
  { name: "list_files", description: "List files and folders under a path in the project (recursive, skips node_modules/.git). Use before reading.",
    input_schema: { type: "object", properties: { path: { type: "string", description: "Folder relative to the project root; default ." } } } },
  { name: "read_file", description: "Read a text file in the project. Returns numbered lines. Use offset/limit for big files.",
    input_schema: { type: "object", properties: { path: { type: "string" }, offset: { type: "integer" }, limit: { type: "integer" } }, required: ["path"] } },
  { name: "search", description: "Search file contents in the project for a regular expression. Returns path:line: text.",
    input_schema: { type: "object", properties: { pattern: { type: "string" }, path: { type: "string" } }, required: ["pattern"] } },
  { name: "write_file", description: "Create or overwrite a file in the project with the full new content. The user sees a diff and approves.",
    input_schema: { type: "object", properties: { path: { type: "string" }, content: { type: "string" } }, required: ["path", "content"] } },
  { name: "edit_file", description: "Replace one exact, unique snippet in a file. old must appear exactly once. The user sees a diff and approves.",
    input_schema: { type: "object", properties: { path: { type: "string" }, old: { type: "string" }, new: { type: "string" } }, required: ["path", "old", "new"] } },
  { name: "run_command", description: "Run a shell command in the project folder (PowerShell on Windows, sh elsewhere). The user approves every command. Stops after 120 s.",
    input_schema: { type: "object", properties: { command: { type: "string" } }, required: ["command"] } },
];

/** Validates a tool input against its schema's required fields and types before anything runs. */
export function validate(name, input) {
  const def = TOOL_DEFS.find((t) => t.name === name);
  if (!def) return `Unknown tool ${name}.`;
  if (!input || typeof input !== "object") return "Input must be an object.";
  for (const r of def.input_schema.required || []) if (input[r] === undefined) return `Missing ${r}.`;
  for (const [k, v] of Object.entries(input)) {
    const t = def.input_schema.properties[k]?.type;
    if (t === "string" && typeof v !== "string") return `${k} must be a string.`;
    if (t === "integer" && !Number.isInteger(v)) return `${k} must be an integer.`;
  }
  return null;
}

/** Shows control characters as visible marks, so escape codes can't hide what you are asked to approve. */
export const plain = (t) => String(t).replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, (c) => `\\x${c.charCodeAt(0).toString(16).padStart(2, "0")}`);

export class Workspace {
  constructor(root, ask, settings) { this.root = realpathSync(resolve(root)); this.ask = ask; this.settings = settings; }

  /** Resolves a path inside the root. Refuses anything outside it, and any path that goes through a link or
   *  junction, including a dangling one that would let a write land outside the project. */
  path(p = ".") {
    const abs = resolve(this.root, p), rel = relative(this.root, abs);
    if (rel.startsWith("..") || isAbsolute(rel) || (rel && rel.split(sep)[0] === "..")) throw new Error(`Refused: ${p} is outside the project folder.`);
    let cur = this.root;
    for (const part of rel.split(sep).filter(Boolean)) {
      cur = join(cur, part);
      let st; try { st = lstatSync(cur); } catch { break; }   // the rest doesn't exist yet
      if (st.isSymbolicLink()) throw new Error(`Refused: ${p} goes through a link (${relative(this.root, cur)}). Links can point outside the project.`);
    }
    return abs;
  }

  /** Writes into .git are refused: a hook or config there runs code on the next git command. Files that tools run
   *  automatically (editor tasks, git hooks managers, CI, package scripts, build files) always ask, even with /auto. */
  writable(abs) {
    const parts = relative(this.root, abs).split(sep).map((x) => x.toLowerCase());
    // Windows reaches one folder by several names (short names like GIT~1, ::$INDEX_ALLOCATION streams, trailing dots), so
    // odd names are refused outright and the real path of the nearest existing folder is compared with the real .git.
    if (parts.some((x) => x.includes(":") || x.includes("~") || /[. ]$/.test(x))) throw new Error("Refused: that file name uses a form Windows treats as another name (~, :, or a trailing dot or space).");
    if (parts.includes(".git")) throw new Error("Refused: files inside .git can run code (hooks, config), so the agent never writes there.");
    const git = join(this.root, ".git");
    if (existsSync(git)) { let near = abs; while (!existsSync(near) && near !== dirname(near)) near = dirname(near);
      const rg = realNative(git).toLowerCase(), rn = realNative(near).toLowerCase();
      if (rn === rg || rn.startsWith(rg + sep)) throw new Error("Refused: files inside .git can run code (hooks, config), so the agent never writes there."); }
    const base = parts[parts.length - 1] || "";
    return parts.some((x) => [".vscode", ".husky", ".github", ".idea", ".devcontainer"].includes(x)) ||
      ["package.json", "makefile", ".npmrc", ".yarnrc", ".yarnrc.yml", ".gitattributes", ".gitmodules", ".envrc", "pyproject.toml", "setup.py", "cargo.toml", "build.gradle", "pom.xml"].includes(base) ||
      /\.(ps1|psm1|bat|cmd|sh|bash|zsh|exe|dll|lnk|vbs|js|mjs|cjs)$/.test(base) && parts.length === 1;   // scripts at the project root
  }

  async run(name, input, signal) {
    switch (name) {
      case "list_files": {
        const base = this.path(input.path || "."), out = [];
        const walk = (d, depth) => { if (out.length > 800 || depth > 6) return;
          for (const e of readdirSync(d, { withFileTypes: true })) { if (SKIP.has(e.name)) continue; const full = join(d, e.name), rel = relative(this.root, full);
            out.push(e.isDirectory() ? rel + "/" : rel); if (e.isDirectory()) walk(full, depth + 1); } };
        walk(base, 0); return cut(out.join("\n") || "(empty)");
      }
      case "read_file": {
        const lines = readFileSync(this.path(input.path), "utf8").split("\n");
        const off = Math.max(0, (input.offset || 1) - 1), lim = input.limit || 2000;
        return cut(lines.slice(off, off + lim).map((l, i) => `${off + i + 1}\t${l}`).join("\n"));
      }
      case "search": {
        let re; try { re = new RegExp(input.pattern); } catch (e) { return `Bad pattern: ${e.message}`; }
        const base = this.path(input.path || "."), hits = [];
        const walk = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { if (SKIP.has(e.name) || hits.length > 300) continue; const full = join(d, e.name);
          if (e.isSymbolicLink()) continue;   // a link could point at files outside the project
          if (e.isDirectory()) walk(full); else if (statSync(full).size < 2e6) { const t = readFileSync(full, "utf8"); if (t.includes("\u0000")) continue;
            t.split("\n").forEach((l, i) => { if (re.test(l)) hits.push(`${relative(this.root, full)}:${i + 1}: ${l.slice(0, 240)}`); }); } } };
        statSync(base).isDirectory() ? walk(base) : null; return cut(hits.join("\n") || "No matches.");
      }
      case "write_file": case "edit_file": {
        const abs = this.path(input.path), risky = this.writable(abs), had = existsSync(abs), before = had ? readFileSync(abs, "utf8") : "";
        let after;
        if (name === "write_file") after = input.content;
        else { const n = before.split(input.old).length - 1; if (!had) return `Refused: ${input.path} does not exist.`; if (n !== 1) return `Refused: the snippet appears ${n} times in ${input.path}; it must appear exactly once.`; after = before.replace(input.old, () => input.new); }
        console.log(color.dim(`\n${had ? "Edit" : "New file"} ${plain(relative(this.root, abs))}`)); console.log(diffLines(plain(before), plain(after)));
        if (risky) console.log(color.yellow("This file can make code run (scripts, hooks, editor or build settings), so it always asks."));
        if (!this.settings.auto || risky) { process.stdout.write("[0m"); const a = await this.ask(risky ? "Apply this change? [y]es / [n]o" : "Apply this change? [y]es / [n]o / [a]lways this session"); if (a === "a" && !risky) this.settings.auto = true; else if (a !== "y") return "The user declined this change."; }
        mkdirSync(dirname(abs), { recursive: true }); writeFileSync(abs, after); return `${had ? "Edited" : "Created"} ${relative(this.root, abs)}.`;
      }
      case "run_command": {
        console.log(color.dim("\nCommand: ") + color.bold(plain(input.command)));
        process.stdout.write("[0m"); const a = await this.ask("Run it? [y]es / [n]o"); if (a !== "y") return "The user declined this command.";
        return new Promise((done) => {
          const win = process.platform === "win32";
          const child = spawn(win ? "powershell.exe" : "sh", win ? ["-NoProfile", "-Command", input.command] : ["-c", input.command], { cwd: this.root, env: process.env });
          let out = ""; const add = (b) => { out += b; process.stdout.write(color.dim(String(b))); };
          child.stdout.on("data", add); child.stderr.on("data", add);
          const kill = () => { try { child.kill(); } catch { /* gone */ } };
          const t = setTimeout(() => { kill(); out += "\n[stopped after 120 seconds]"; }, 120_000);
          signal?.addEventListener("abort", kill, { once: true });
          child.on("close", (code) => { clearTimeout(t); done(cut(`${out}\n[exit code ${code}]`)); });
          child.on("error", (e) => { clearTimeout(t); done(`Could not start: ${e.message}`); });
        });
      }
    }
    return `Unknown tool ${name}.`;
  }
}
