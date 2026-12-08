// Builds the static site into site/dist from the brand config, the gas measurements and the release manifest.
// node site/build.mjs   (run scripts/package.mjs first so the download section has sizes and checksums)
import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync, readdirSync } from "node:fs";
import { build } from "esbuild";
import { landing } from "./landing.mjs";

const B = JSON.parse(readFileSync("site/brand.json", "utf8"));
const PROOF = existsSync("site/proof.json") ? JSON.parse(readFileSync("site/proof.json", "utf8")) : null;
const MAIN = existsSync("deployments/4663.json") ? JSON.parse(readFileSync("deployments/4663.json", "utf8")) : null;
const REL = existsSync("release/manifest.json") ? JSON.parse(readFileSync("release/manifest.json", "utf8")) : { files: [] };
const PRICE = existsSync("site/price.json") ? JSON.parse(readFileSync("site/price.json", "utf8")) : { ethUsd: 1600, gwei: 0.02, date: "2026-12-07" };
// Gas measured by the Hardhat tests (test/vault.test.js, test/mldsa.test.js). Whole-transaction gas.
const GAS = [
  { k: "send", label: "Owner action, key registered", gas: 3_689_788, src: "vault test" },
  { k: "send_unreg", label: "Owner action, key not registered", gas: 16_953_575, src: "vault test" },
  { k: "register", label: "Register a key (once per key, three transactions)", gas: 9_364_025 + 9_364_841 + 3_533_292, src: "verifier test" },
  { k: "rotate", label: "Rotate the owner key", gas: 4_156_071, src: "vault test" },
  { k: "agent", label: "Agent payment within allowance", gas: 64_062, src: "vault test" },
  { k: "create", label: "Create a vault", gas: 1_558_093, src: "vault test" },
];
const fmt = (n) => n.toLocaleString("en-US");
const usd = (g) => (g * PRICE.gwei * 1e-9 * PRICE.ethUsd);
const money = (x) => (x < 0.01 ? `$${x.toFixed(4)}` : `$${x.toFixed(2)}`);
const fileOf = (name) => REL.files.find((f) => f.name === name);
const caShort = B.ca ? `${B.ca.slice(0, 6)}…${B.ca.slice(-4)}` : "";

const head = (title, desc) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title><meta name="description" content="${desc}"><meta property="og:title" content="${title}"><meta property="og:description" content="${desc}">
<link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/media/apple-touch-icon.png"><link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400..600&display=swap" rel="stylesheet"><link rel="stylesheet" href="/style.css"></head><body>`;
const nav = () => `<header class="nav"><div class="wrap"><a class="logo" href="/"><span class="mark"></span>${B.name}</a>
<nav><a href="/#how">How it works</a><a href="/try">Try it</a><a href="/docs">Guide</a><a href="/#pricing">Pricing</a><a href="/#faq">FAQ</a><a href="/tokenomics">Tokenomics</a>${B.github ? `<a href="${B.github}" rel="noopener">GitHub</a>` : ""}${B.x ? `<a href="${B.x}" rel="noopener">X</a>` : ""}</nav><span class="sp"></span>
${B.ca ? `<button class="ca" data-copy="${B.ca}">CA ${caShort}</button>` : ""}<a class="btn ghost sm" href="/wallet">Open wallet</a><a class="btn sm" href="/#terminal">Download</a></div></header>`;
const foot = () => `<footer><div class="wrap"><div class="grid"><div><a class="logo" href="/"><span class="mark"></span>${B.name}</a><p style="margin-top:12px;max-width:320px">A post-quantum vault on Robinhood Chain: live on mainnet as a beta (keep at most 0.05 ETH per vault), and on testnet for free.</p>${B.x ? `<a href="${B.x}" style="margin-top:10px">X ↗</a>` : ""}${B.github ? `<a href="${B.github}" rel="noopener" style="margin-top:10px;margin-left:14px">GitHub ↗</a>` : ""}</div>
<div><b>Product</b><a href="/wallet">Open the wallet</a><a href="/#download">Download</a><a href="/#pricing">Pricing</a><a href="/#costs">Costs</a></div>
<div><b>Learn</b><a href="/docs">Guide</a><a href="/try">Playground</a><a href="/benchmark">Benchmark</a><a href="/tokenomics">Tokenomics</a><a href="/#faq">FAQ</a></div>
<div><b>Developers</b><a href="/docs#x402">Agent payments</a><a href="/docs#source">Deploy from source</a><a href="/docs#network">Network details</a><a href="/docs#troubleshooting">Troubleshooting</a></div>
<div><b>Legal</b><a href="/terms">Terms</a><a href="/privacy">Privacy</a><a href="/refunds">Refunds</a></div></div><p style="margin-top:36px">${B.name} beta. Nothing here is investment advice.</p></div></footer>
<div class="toast" id="toast"></div><script>${COMMON_JS}</script></body></html>`;
const COMMON_JS = `
const toast=(m)=>{const t=document.getElementById("toast");t.textContent=m;t.className="toast show";clearTimeout(toast.t);toast.t=setTimeout(()=>t.className="toast",2400)};
document.addEventListener("click",(e)=>{const b=e.target.closest("[data-copy]");if(b){navigator.clipboard.writeText(b.dataset.copy).then(()=>toast("Copied"));}});
const io=new IntersectionObserver((es)=>es.forEach((x)=>{if(x.isIntersecting){x.target.classList.add("in");io.unobserve(x.target)}}),{threshold:.12});
document.querySelectorAll(".reveal").forEach((el)=>io.observe(el));`;
const page = (title, desc, body, extraJs = "") => head(title, desc) + nav() + `<main class="shell">${body}</main>` + foot().replace("</body>", (extraJs ? `<script>${extraJs}</script>` : "") + "</body>");

// ------------------------------------------------------------------ home
const dl = (name, sys, note, how) => { const f = fileOf(name); return `<div class="card"><span class="tag">${sys}</span><h3><code>${name}</code></h3><p class="small muted">${f ? `${f.sizeHuman} · ` : ""}${note}</p><p class="small" style="margin-top:10px">${how}</p>
<div style="margin-top:16px"><a class="btn sm" href="/release/${name}" ${f ? "" : 'aria-disabled="true"'}>Download</a></div>${f ? `<p class="mono muted" style="font-size:11px;margin-top:12px;word-break:break-all">SHA-256 ${f.sha256}</p>` : ""}</div>`; };
const agentRows = REL.files.filter((f) => f.kind === "agent").map((f) => `<tr><td>${f.system}</td><td><code>${f.name}</code></td><td>${f.tested || ""}</td><td class="n">${f.sizeHuman}</td><td class="mono" style="font-size:11px;word-break:break-all">${f.sha256}</td></tr>`).join("");

const home = page(`${B.name}: ${B.tagline.toLowerCase()}`, `A smart account on Robinhood Chain where every withdrawal needs an ML-DSA-65 signature, verified on-chain.`, `
<div class="hero"><div class="wrap"><div class="grid">
 <div><div class="eyebrow">FIPS 204 · ML-DSA-65 · Robinhood Chain</div>
  <h1>Your vault signs with a key quantum computers can't forge.</h1>
  <p class="lead" style="margin-top:20px">A smart account where every withdrawal needs an ML-DSA-65 signature, and the contract checks that signature itself. No ECDSA key can move the funds.</p>
  <div class="cta"><a class="btn" href="#how">See how it works</a><a class="btn ghost" href="/wallet">Open the wallet</a></div>
  ${B.ca ? `<div style="margin-top:22px"><button class="ca" data-copy="${B.ca}">CA ${B.ca}</button></div>` : ""}
  <div class="stats"><div><b>NIST level 3</b><span>ML-DSA-65, FIPS 204</span></div><div><b>${money(usd(GAS[0].gas))}</b><span>per signed transfer on mainnet</span></div><div><b>${fmt(GAS[0].gas)}</b><span>gas, key registered</span></div></div>
  <div class="stack"><span>ML-DSA-65</span><span>Robinhood Chain</span><span>Arbitrum Nitro</span><span>x402</span><span>@noble/post-quantum</span></div>
 </div>
 <div class="demo" id="demo"><div class="eyebrow" style="margin-bottom:10px">Signed here, verified on-chain</div>
  <div class="row"><span>Action</span><b>Send 0.001 ETH</b></div><div class="row"><span>To</span><b class="mono">0x7099…79C8</b></div><div class="row"><span>Valid for</span><b>30 min</b></div><div class="row"><span>Nonce</span><b>0</b></div>
  <div style="margin-top:14px;font-size:13px" class="muted">ML-DSA-65 signature <b class="mono" id="sigN" style="color:var(--ink)">0</b> / 3,309 bytes</div>
  <div class="sigbar"><i id="sigBar"></i></div><div class="bits" id="bits"></div>
  <div class="verdict" id="verdict">✓ Verified by the vault <span class="mono" style="margin-left:auto;font-weight:500;color:var(--soft)">${(GAS[0].gas / 1e6).toFixed(2)}M gas · ${money(usd(GAS[0].gas))}</span></div>
  <p class="small muted" style="margin-top:12px">A real run from the test suite: the relayer paid gas and had no other power. <a href="#" id="replay">Replay</a></p></div>
</div></div></div>

<section id="product"><div class="wrap"><div class="eyebrow">What you get</div><h2 class="reveal">Hard to forge, simple to use.</h2><p class="lead">One post-quantum owner key, checked by the contract itself, and a capped everyday key for your agent.</p>
<div class="grid g3" style="margin-top:36px">
 <div class="card reveal"><span class="tag">Owner key</span><h3>Post-quantum by default</h3><p>Every withdrawal and every settings change needs an ML-DSA-65 signature. Your 32-byte seed never leaves your computer; the chain only ever sees signatures.</p></div>
 <div class="card reveal"><span class="tag">Agent allowance</span><h3>A budget for your AI agent</h3><p>Give an agent its own ordinary key that can send one asset up to a daily limit until an end date. About ${fmt(GAS[4].gas)} gas a payment, revoked with one signature.</p></div>
 <div class="card reveal"><span class="tag">Rotation</span><h3>New key, same address</h3><p>Rotate the owner key whenever you like. Balances, approvals and the agent allowance stay where they are; the old key stops working at once.</p></div>
</div></div></section>

<section id="how"><div class="wrap"><div class="eyebrow">How it works</div><h2>From signature to settlement.</h2><p class="lead">No step relies on an ECDSA key.</p>
<div class="grid g4 steps" style="margin-top:36px">
 <div class="card reveal"><h3>Sign the action</h3><p>Your ML-DSA-65 key signs a 32-byte EIP-712 digest of the target, amount, calldata, gas, nonce and deadline.</p></div>
 <div class="card reveal"><h3>Anyone submits it</h3><p>A relayer, or your own gas account, sends the transaction and pays gas. Submitting gives no authority.</p></div>
 <div class="card reveal"><h3>The contract verifies</h3><p>The vault checks the 3,309-byte signature against your stored 1,952-byte public key, in the EVM.</p></div>
 <div class="card reveal"><h3>The call runs</h3><p>With exactly the gas you signed for. The nonce moves on, so the signature can't be used twice.</p></div>
</div></div></section>

<section id="keys"><div class="wrap"><div class="eyebrow">Access levels</div><h2>One vault, four kinds of access.</h2><p class="lead">Only the post-quantum key can move funds or change settings. Everything else is capped or powerless.</p>
<div class="grid g2" style="margin-top:36px">
 <div class="card reveal"><span class="tag">ML-DSA-65</span><h3>Owner key</h3><p>Moves any amount and changes settings. A 32-byte seed only you hold. Each signature names the chain, the vault and a deadline.</p></div>
 <div class="card reveal"><span class="tag ok">same address</span><h3>Key rotation</h3><p>Sign once with the old key to install a new one. Old signatures stop working right away; nothing to migrate.</p></div>
 <div class="card reveal"><span class="tag warn">capped</span><h3>Agent allowance</h3><p>An everyday key that can send one asset up to a daily limit until an end date. If it leaks, at most the daily limit can go until you revoke it.</p></div>
 <div class="card reveal"><span class="tag err">no power</span><h3>Relayers</h3><p>Anyone can submit your signed action and pay its gas. They can't change the amount, the receiver or the gas it gets. A failed call reverts and the signature stays valid until its deadline.</p></div>
</div></div></section>

<section id="uses"><div class="wrap"><div class="eyebrow">Use cases</div><h2>Where a post-quantum key pays off.</h2>
<div class="grid g3" style="margin-top:36px">
 <div class="card reveal"><h3>AI agents</h3><p>Fund a vault, give your agent an allowance in USDG, and let it pay x402 APIs. The daily limit is enforced on-chain, whatever the agent is told.</p></div>
 <div class="card reveal"><h3>Long-term holdings</h3><p>Savings that sit behind a key built for the era after ECDSA. Nothing else can sign for them.</p></div>
 <div class="card reveal"><h3>Gasless signing</h3><p>Sign on an offline machine; let any connected machine or service submit it and pay the gas.</p></div>
</div></div></section>

<section id="costs"><div class="wrap"><div class="eyebrow">Costs</div><h2>Costs, measured.</h2><p class="lead">Gas from our own tests with signatures made by @noble/post-quantum, priced at Robinhood Chain mainnet rates.</p>
<div class="tablewrap" style="margin-top:30px"><table><tr><th>Action</th><th class="n">Gas</th><th class="n">Cost</th></tr>${GAS.map((g) => `<tr><td>${g.label}</td><td class="n">${fmt(g.gas)}</td><td class="n" data-gas="${g.gas}">≈ ${money(usd(g.gas))}</td></tr>`).join("")}</table></div>
<p class="small muted" style="margin-top:12px"><span id="gp">${PRICE.gwei} gwei</span> and ETH at $${fmt(PRICE.ethUsd)} on ${PRICE.date}. Execution gas only; L1 data fees raise the cost of the 3.3 KB signature when they aren't zero.</p>
<div class="card" style="margin-top:26px"><h3>What does your ETH cover?</h3><div class="grid g4" style="margin-top:14px;align-items:end"><div><label class="small muted">ETH in your gas account</label><input id="calcEth" value="0.01" style="width:100%;margin-top:6px;padding:10px;border-radius:10px;border:1px solid var(--line2);background:#0b0c0f;color:var(--ink);font:inherit"></div>
<div><b id="cSend" style="font-size:26px">–</b><div class="small muted">owner actions</div></div><div><b id="cRot" style="font-size:26px">–</b><div class="small muted">key rotations</div></div><div><b id="cAg" style="font-size:26px">–</b><div class="small muted">agent payments</div></div></div></div>
</div></section>

<section id="limits"><div class="wrap"><div class="eyebrow">Limits</div><h2>What ${B.name} doesn't protect.</h2><p class="lead">Worth knowing before you move anything you can't afford to lose.</p>
<div class="grid g2" style="margin-top:36px">
 <div class="card"><span class="tag">out of scope</span><h3>The chain itself</h3><p>Robinhood Chain's sequencer, bridge and Ethereum still use ECDSA. ${B.name} secures your account, not the network under it.</p></div>
 <div class="card"><span class="tag warn">capped</span><h3>The agent key</h3><p>It's an ordinary key. If it leaks, at most the daily allowance can go each day until you revoke it.</p></div>
 <div class="card"><span class="tag err">no recovery</span><h3>A lost owner key</h3><p>There's no recovery contract and no guardian. Keep the backup file somewhere other than this computer.</p></div>
 <div class="card"><span class="tag warn">beta</span><h3>Beta code</h3><p>The vault and its ML-DSA-65 verifier are new and not yet audited. Use testnet, or the mainnet beta with at most 0.05 ETH in a vault.</p></div>
</div>
<div class="tablewrap" style="margin-top:26px"><table><tr><th>What</th><th>Network</th><th>Status</th></tr><tr><td>Wallet, vault and ML-DSA-65 verifier</td><td>Mainnet · chain 4663</td><td>Live beta: keep at most 0.05 ETH per vault</td></tr><tr><td>Pro / Team plans</td><td>Mainnet · chain 4663</td><td>Live, paid in USDG</td></tr><tr><td>Testnet</td><td>Testnet · chain 46630</td><td>Free: the wallet deploys its own contracts</td></tr><tr><td>Cost figures</td><td>Mainnet · chain 4663</td><td>Reads the live gas price only</td></tr></table></div>
</div></section>

<section id="pricing"><div class="wrap"><div class="eyebrow">Pricing</div><h2>The wallet and the vault are free.</h2><p class="lead">Pro and Team add services we run for you; they aren't open yet.</p>
<div class="grid g3" style="margin-top:36px">
 <div class="card"><span class="tag ok">available now</span><h3>Free</h3><p style="font-size:34px;color:var(--ink);font-weight:800">$0</p><p>Everything that ships today. You pay your own gas.</p><ul class="small soft" style="margin-top:12px;padding-left:18px"><li>Wallet for Windows, macOS, Linux and the browser</li><li>ML-DSA-65 vault, verified on-chain</li><li>Key rotation on the same address</li><li>Agent allowance for x402 payments</li></ul><a class="btn sm" href="#download" style="margin-top:18px">Download</a></div>
 <div class="card"><span class="tag">coming soon</span><h3>Pro</h3><p style="font-size:34px;color:var(--ink);font-weight:800">$20<span class="small muted"> / month</span></p><p>A hosted relayer that submits your signed actions and pays the gas, alerts when your vault moves funds, email support.</p></div>
 <div class="card"><span class="tag">coming soon</span><h3>Team</h3><p style="font-size:34px;color:var(--ink);font-weight:800">$100<span class="small muted"> / month</span></p><p>Several vaults on one plan, shared alerts and activity, priority support.</p></div>
</div></div></section>

<section id="agent"><div class="wrap"><div class="eyebrow">Terminal agent</div><h2>An agent in your terminal.</h2><p class="lead">Type <code>${B.cli}</code> in a project folder and ask for what you want built or fixed. It reads and edits the files in that folder and runs commands, with the model and key you choose. Files outside the folder are off limits.</p>
<div class="grid g2" style="margin-top:30px">
 <div class="tablewrap"><table><tr><th>Provider</th><th>Your key</th><th>Without one</th></tr><tr><td>Anthropic</td><td><code>ANTHROPIC_API_KEY</code></td><td>Shared key</td></tr><tr><td>Google Gemini</td><td><code>GEMINI_API_KEY</code></td><td>Needs your key</td></tr><tr><td>NVIDIA</td><td><code>NVIDIA_API_KEY</code></td><td>Shared key</td></tr><tr><td>OpenAI</td><td><code>OPENAI_API_KEY</code></td><td>Needs your key</td></tr><tr><td>OpenRouter</td><td><code>OPENROUTER_API_KEY</code></td><td>Needs your key</td></tr><tr><td>Ollama</td><td>None</td><td>Free, local</td></tr><tr><td>Your own server</td><td>Optional</td><td>Your server</td></tr></table></div>
 <div><div class="card"><h3>You approve every change</h3><p>Every command asks first, always. File changes show a diff and ask, unless you turn on <code>/auto on</code>. Ctrl+C stops the current step and keeps the conversation.</p></div>
 <div class="card" style="margin-top:18px"><h3>Start free, or bring your key</h3><p>Without a key, Anthropic and NVIDIA run on our shared key: 20 requests per person and 200 for everyone per day, default model only, 8,192 output tokens per reply. With your own key there's no limit from us and requests go straight to your provider.</p></div></div>
</div></div></section>

<section id="download"><div class="wrap"><div class="eyebrow">Download</div><h2>Get ${B.name}.</h2><p class="lead">The wallet is one file that runs in your browser. It makes your ML-DSA-65 key, keeps it encrypted on this computer and talks only to Robinhood Chain. The agent is one program for your terminal; the install command sets up both.</p>
<div class="grid g3" style="margin-top:36px">
 ${dl(`${B.cli}-windows.zip`, "Windows", "Windows 10 or 11 with Chrome or Edge.", `Unzip it, then open <code>${B.name}.html</code> in Chrome or Edge.`)}
 ${dl(`${B.cli}-macos.zip`, "macOS", "Any Mac with Chrome.", `Unzip it, move <code>${B.name}.html</code> to Documents and open it in Chrome.`)}
 ${dl(`${B.cli}-linux.tar.gz`, "Linux", "Any distribution with Chrome or Chromium.", `Extract with <code>tar xzf</code>, then open <code>${B.name}.html</code> in Chrome.`)}
</div>
<h3 style="margin-top:44px">Install the agent and the wallet from a terminal</h3>
<p class="small muted" style="margin-top:6px">Both installers check every file against SHA256SUMS and install nothing if one doesn't match. No admin rights needed.</p>
<div class="grid g2" style="margin-top:14px"><div><p class="small muted">macOS, Linux</p><div class="copyrow"><code id="ish">curl -fsSL ORIGIN/install.sh | sh</code><button class="btn ghost sm" data-copy-cmd="ish">Copy</button></div></div>
<div><p class="small muted">Windows PowerShell</p><div class="copyrow"><code id="ips">irm ORIGIN/install.ps1 | iex</code><button class="btn ghost sm" data-copy-cmd="ips">Copy</button></div></div></div>
${agentRows ? `<h3 style="margin-top:44px">The agent, one file per system</h3><div class="tablewrap" style="margin-top:14px"><table><tr><th>System</th><th>File</th><th>Tested</th><th class="n">Size</th><th>SHA-256</th></tr>${agentRows}</table></div>` : ""}
<p class="small muted" style="margin-top:16px">Or skip installing and <a href="/wallet">open the wallet in your browser</a>. Tested in Chrome and Edge.</p>
</div></section>

<section id="faq"><div class="wrap" style="max-width:860px"><div class="eyebrow">FAQ</div><h2>Before you install.</h2>
${[
  ["Do I need an account?", `No. The wallet is one HTML file that runs in your browser and makes your keys on your computer. There's nothing to sign up for.`],
  ["Where are my keys kept?", `In your browser's storage on this computer, encrypted with your password (scrypt and AES-256-GCM), and in the backup file the wallet asks you to save. The wallet talks only to the Robinhood Chain RPC of the network you picked.`],
  ["What if I forget my password or lose this computer?", `Nobody can reset the password. Your backup file and its password restore the wallet on any computer. Without both, the vault's funds can't be recovered.`],
  ["Which network does it use?", `Robinhood Chain Testnet (chain 46630), and Robinhood Chain mainnet (chain 4663) as a beta. During the beta the wallet warns above 0.05 ETH in a vault and caps an agent allowance at 0.05 ETH a day. The cap lives in the wallet, not in the contract.`],
  ["What does it cost?", `The wallet is free. Creating and registering a vault takes a few transactions (about ${fmt(GAS[5].gas + GAS[2].gas)} gas in total). After that each owner action uses about ${(GAS[0].gas / 1e6).toFixed(1)}M gas, around ${money(usd(GAS[0].gas))} at mainnet prices on ${PRICE.date}.`],
  ["Why is there a separate gas account?", `The chain only accepts fees from ordinary ECDSA accounts. The gas account pays fees for your signed actions and can't move vault funds; only your ML-DSA-65 signature can.`],
  ["What can an AI agent do with an allowance?", `Send one asset from the vault, up to a daily limit, until the end date you set. If its key leaks, at most the daily limit can go each day (up to twice that around midnight UTC) until you revoke it.`],
  ["Can I change my owner key?", `Yes. Rotate owner key installs a new ML-DSA-65 key and keeps the same address, funds and allowance. Download a new backup afterwards; older ones hold the old key.`],
].map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join("")}
<div class="card" style="margin-top:40px;text-align:center"><h3>Try it on testnet first.</h3><p>Create a vault, sign a transfer with ML-DSA-65 and watch Robinhood Chain verify it.</p><div style="margin-top:16px;display:flex;gap:10px;justify-content:center;flex-wrap:wrap"><a class="btn" href="/wallet">Open the wallet</a><a class="btn ghost" href="/docs">Read the guide</a></div></div>
</div></section>`, `
for(const id of ["ish","ips"]){const el=document.getElementById(id);el.textContent=el.textContent.replace("ORIGIN",location.origin);}
document.querySelectorAll("[data-copy-cmd]").forEach((b)=>b.addEventListener("click",()=>navigator.clipboard.writeText(document.getElementById(b.dataset.copyCmd).textContent).then(()=>toast("Copied"))));
// signing demo
const bits=document.getElementById("bits");for(let i=0;i<264;i++)bits.appendChild(document.createElement("b"));
function play(){const N=3309,bar=document.getElementById("sigBar"),n=document.getElementById("sigN"),v=document.getElementById("verdict"),bs=[...bits.children];v.classList.remove("on");bs.forEach(b=>b.className="");let i=0;const t=setInterval(()=>{i=Math.min(N,i+97);bar.style.width=(i/N*100)+"%";n.textContent=i.toLocaleString("en-US");const k=Math.floor(i/N*bs.length);for(let j=0;j<k;j++)if(!bs[j].dataset.s){bs[j].dataset.s=1;if(Math.random()<.5)bs[j].className="on"}if(i>=N){clearInterval(t);bs.forEach(b=>delete b.dataset.s);setTimeout(()=>v.classList.add("on"),350)}},30)}
new IntersectionObserver((e,o)=>{if(e[0].isIntersecting){play();o.disconnect()}}).observe(document.getElementById("demo"));
document.getElementById("replay").addEventListener("click",(e)=>{e.preventDefault();play()});
// live gas price + calculator
let gwei=${PRICE.gwei};const G={send:${GAS[0].gas},rot:${GAS[3].gas},ag:${GAS[4].gas}};
function calc(){const eth=parseFloat(document.getElementById("calcEth").value)||0,w=eth*1e9/gwei;const f=(g)=>Math.floor(w/g).toLocaleString("en-US");document.getElementById("cSend").textContent=f(G.send);document.getElementById("cRot").textContent=f(G.rot);document.getElementById("cAg").textContent=f(G.ag)}
document.getElementById("calcEth").addEventListener("input",calc);calc();
fetch("https://rpc.mainnet.chain.robinhood.com",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:1,method:"eth_gasPrice",params:[]})}).then(r=>r.json()).then(j=>{const g=parseInt(j.result,16)/1e9;if(g>0){gwei=g;document.getElementById("gp").textContent=g.toFixed(4)+" gwei (live)";document.querySelectorAll("[data-gas]").forEach(td=>{const u=td.dataset.gas*g*1e-9*${PRICE.ethUsd};td.textContent="≈ "+(u<0.01?"$"+u.toFixed(4):"$"+u.toFixed(2))});calc()}}).catch(()=>{});
`);

// ------------------------------------------------------------------ docs
const docs = page(`Guide · ${B.name}`, `Install the wallet, create a vault, send, and give an AI agent an allowance.`, `<div class="wrap docs">
<aside><b>Wallet</b><a href="#start">Getting started</a><a href="#install">Install</a><a href="#create">Create a wallet</a><a href="#fund">Fund the gas account</a><a href="#vault">Create your vault</a><a href="#send">Send from the vault</a><a href="#allowance">Agent allowance</a><a href="#rotate">Rotate the owner key</a><a href="#backup">Backup and restore</a>
<b>Agent</b><a href="#agent">The terminal agent</a><a href="#models">Models and keys</a><a href="#commands">Commands</a><a href="#safety">What it may do</a>
<b>Plans</b><a href="#plans">Pro and Team</a><a href="#relayer">The relayer</a><a href="#alerts">Alerts</a><a href="#pass">Agent pass</a>
<b>Developers</b><a href="#x402">Pay x402 APIs from an agent</a><a href="#contracts">Contracts</a><a href="#source">Deploy from source</a><a href="#network">Network details</a><a href="#mainnet">Mainnet contracts</a><a href="#proof">Proof on mainnet</a>
<b>Help</b><a href="#privacy">Your data</a><a href="#troubleshooting">Troubleshooting</a></aside>
<article>
<div class="eyebrow">Documentation</div><h1 style="font-size:46px">Guide</h1><p class="lead" style="margin-top:14px">Everything from installing the wallet to giving an AI agent an allowance.</p>
<div class="note">${B.name} runs on Robinhood Chain mainnet as a beta, and on testnet for free. On mainnet, keep at most 0.05 ETH in a vault.</div>
<h2 id="start">Getting started</h2><ol><li><b>Install the wallet</b>: one command, a download, or open it in the browser.</li><li><b>Create a wallet</b>: pick a password and save the backup file.</li><li><b>Fund the gas account</b> with a little ETH: about 0.002 ETH covers creating a vault and many actions on mainnet. On testnet, use the faucet.</li><li><b>Create your vault</b>: the wallet deploys it and registers your ML-DSA-65 key.</li><li><b>Send from the vault</b>: sign on your computer and watch the chain check it.</li></ol>
<h2 id="install">Install</h2><p>One command installs both parts: the terminal agent as the <code>${B.cli}</code> command, and the wallet, a single HTML file that's the same on every system.</p>
<pre>curl -fsSL ${"${ORIGIN}"}/install.sh | sh        # macOS, Linux
irm ${"${ORIGIN}"}/install.ps1 | iex              # Windows PowerShell</pre>
<div class="tablewrap"><table><tr><th>System</th><th>Installs to</th><th>Opens with</th></tr><tr><td>macOS, Linux</td><td>Agent: <code>~/.local/bin/${B.cli}</code><br>Wallet: <code>~/${B.name}/${B.name}.html</code></td><td><code>${B.cli}</code>; the wallet with <code>${B.cli} wallet</code></td></tr><tr><td>Windows</td><td>Agent: <code>%LOCALAPPDATA%\\${B.name}\\bin\\${B.cli}.exe</code><br>Wallet: <code>%LOCALAPPDATA%\\${B.name}\\${B.name}.html</code></td><td><code>${B.cli}</code> in a new terminal; the wallet with <code>${B.cli} wallet</code></td></tr></table></div>
<p>You can also skip installing and <a href="/wallet">open the wallet in your browser</a>. Use Chrome or Edge.</p>
<h2 id="create">Create a wallet</h2><ol><li>Open the wallet and choose <b>Create a wallet</b>.</li><li>Pick the network and a password of at least 10 characters. It encrypts your keys on this computer and in the backup file. Nobody can reset it.</li><li>Confirm that losing both this computer and the backup file, or forgetting the password, means losing the funds. Choose <b>Create wallet</b>; the backup file downloads straight away.</li></ol><p>The wallet now holds two keys: your ML-DSA-65 owner key, which controls the vault, and an ordinary gas account that only pays network fees.</p>
<h2 id="fund">Fund the gas account</h2><p>Copy the <b>Gas account</b> address and send it a little ETH on the network you picked. On mainnet, about 0.002 ETH is enough to start. On testnet, use the <a href="https://faucet.testnet.chain.robinhood.com" target="_blank" rel="noopener">Robinhood Chain faucet</a>. The gas account can't move vault funds: if someone gets its key, they can spend its ETH on fees and nothing else.</p>
<h2 id="vault">Create your vault</h2><p>Choose <b>Create vault</b>. On a network without shared contracts the wallet first deploys the key store, the verifier and the factory. Then it creates your vault and registers your key in three transactions, so later actions need about ${(GAS[0].gas / 1e6).toFixed(1)}M gas instead of ${(GAS[1].gas / 1e6).toFixed(0)}M. If setup stops halfway, choose <b>Create vault</b> again and it carries on. Download a fresh backup once the vault exists.</p>
<h2 id="send">Send from the vault</h2><p>Under <b>Send from vault</b>, enter the receiver and the amount, and pick ETH or USDG. Choose <b>Sign and send</b>. Your key signs on this computer and the gas account submits the transaction. The signature covers the chain, this vault, a nonce, the gas the call gets and a deadline 30 minutes out. The wallet computes what it signs itself instead of trusting the RPC node.</p>
<h2 id="allowance">Agent allowance</h2><p>Enter the agent's address, the daily limit, the asset and how many days it lasts (1 to 365), then <b>Sign and set allowance</b>. <b>Revoke allowance</b> ends it with one owner signature. The limit resets at midnight UTC, so around midnight an agent can spend up to two days' limit. A vault has one allowance at a time.</p>
<h2 id="rotate">Rotate the owner key</h2><p>Enter your password and choose <b>Rotate owner key</b>. The wallet makes a new key and saves it, encrypted, before anything is sent. Your current key signs the switch (about ${(GAS[3].gas / 1e6).toFixed(1)}M gas), then the wallet registers the new key. Download a backup straight away: older backups hold the old key. If the wallet closes halfway, the next unlock asks the vault which key it answers to and keeps that one.</p>
<h2 id="backup">Backup and restore</h2><p>The backup file holds your keys encrypted with your password, plus your vault address. To restore on another computer, open the wallet, choose <b>Restore from backup</b>, pick the file and enter its password.</p>
<h2 id="agent">The terminal agent</h2><p>Open a terminal in a project folder and type <code>${B.cli}</code>. Ask for what you want: a new page, a fix, a refactor, a test run. It reads and searches the files in that folder, edits them and runs commands.</p><pre>cd my-project && ${B.cli}
${B.cli} "add a dark mode toggle to index.html"</pre>
<h2 id="models">Models and keys</h2><p>Add a key with <code>/key &lt;provider&gt; &lt;key&gt;</code>, or set the environment variable, which wins over a saved key. Choose a model with <code>/model &lt;provider&gt;</code> or <code>/model &lt;provider&gt;:&lt;model&gt;</code>. A fallback model, set with <code>/fallback &lt;provider&gt;:&lt;model&gt;</code>, takes over when the main one is overloaded, rate limited or out of credit.</p><p>Without a key, Anthropic and NVIDIA run on our shared key: free, 20 requests per person and 200 for everyone per day, default model only, output capped at 8,192 tokens per reply.</p>
<h2 id="commands">Commands</h2><div class="tablewrap"><table><tr><th>Type</th><th>To</th></tr><tr><td><code>/model</code></td><td>See or change the model</td></tr><tr><td><code>/providers</code></td><td>List providers and which have a key; <code>/providers custom &lt;url&gt;</code> sets your own server</td></tr><tr><td><code>/fallback</code></td><td>Set the fallback model, or <code>/fallback off</code></td></tr><tr><td><code>/key &lt;provider&gt; &lt;key&gt;</code></td><td>Save a key on this computer</td></tr><tr><td><code>/auto on</code>, <code>/auto off</code></td><td>Let file changes run without asking, or ask again</td></tr><tr><td><code>/clear</code></td><td>Start a new conversation</td></tr><tr><td><code>/help</code>, <code>/exit</code></td><td>List the commands, or quit</td></tr><tr><td><code>${B.cli} wallet</code></td><td>Open the wallet (from the shell)</td></tr></table></div>
<h2 id="safety">What it may do</h2><ul><li><b>Files</b>: only inside the folder you started it in. Paths that lead outside, including through links, are refused.</li><li><b>Changes</b>: every write or edit shows a diff and waits for y, n or a (yes, and stop asking).</li><li><b>Commands</b>: always ask first, even with <code>/auto on</code>, and stop after 120 seconds.</li><li><b>Long output</b>: files and command output over 30,000 characters are cut before they go to the model.</li></ul><p>There's no sandbox beyond these prompts. Read each command before you approve it.</p>
<h2 id="plans">Pro and Team</h2><p>Plans live in the <code>PQSubscriptions</code> contract and are paid in USDG straight from your vault. On the wallet's <b>Plan</b> card pick Pro (20 USDG) or Team (100 USDG) and choose <b>Sign and subscribe</b>. You sign twice: an approval for up to 12 periods, then the subscription. Our keeper calls <code>renew</code> in the last two days of each 30-day period. <b>Cancel renewal</b> stops it and keeps the time you paid for. A Team subscriber can add up to four other vaults as members.</p>
<div class="tablewrap"><table><tr><th></th><th>Free</th><th>Pro</th><th>Team</th></tr><tr><td>Price</td><td>$0</td><td>20 USDG / 30 days</td><td>100 USDG / 30 days</td></tr><tr><td>Vaults</td><td>1</td><td>1</td><td>5</td></tr><tr><td>Relayer gas</td><td>none, you pay</td><td>0.005 ETH a period (~60 actions)</td><td>0.025 ETH a period (~330 actions)</td></tr><tr><td>Alerts</td><td>no</td><td>Discord or webhook</td><td>Discord or webhook, every vault</td></tr><tr><td>Agent shared key</td><td>20 a day</td><td>up to 200 a day</td><td>up to 1,000 a day</td></tr></table></div>
<h2 id="relayer">The relayer</h2><p>With a plan, tick <b>Send my signed actions through the relayer</b>. Your key still signs on your computer; the relayer only submits the signed action and pays the gas, so it can't change the amount, the receiver or anything else. It checks the action first and sends nothing that the vault would reject. The fees it pays count against the period's budget (0.005 ETH on Pro, 0.025 ETH on Team), shown on the Plan card. If fees spike, the relayer waits instead of paying them.</p>
<h2 id="alerts">Alerts</h2><p>Paste a Discord channel webhook (Server settings, Integrations, Webhooks) or any https URL and choose <b>Sign and save</b>. The owner key signs the setting, so nobody else can point your alerts somewhere else. You get a message for deposits, signed actions, agent payments, allowance changes and key rotations.</p>
<h2 id="pass">Agent pass</h2><p>Choose <b>Make pass</b> on the Plan card and run <code>/pass &lt;pass&gt;</code> in the terminal agent, or set <code>KAEON_PASS</code>. The pass is signed by your owner key, lasts 30 days and lifts the shared-key limit to your plan's. <code>/pass off</code> removes it. Treat the pass like a password: anyone holding it uses your plan's limit until it expires. Rotating your key ends every pass within ten minutes.</p>
<h2 id="team">Team members</h2><p>On a Team plan, paste another vault's address under <b>Invite team members</b> and sign. Nothing changes for that vault until its owner opens their own wallet and chooses <b>Join team</b> on the Plan card. A member can leave, and you can remove a member, at any time.</p>
<h2 id="x402">Pay x402 APIs from an agent</h2><p><code>payingFetch</code> is a fetch for agents that answers HTTP 402 by paying in USDG. When the agent's balance is short, it draws only the difference from the vault through its allowance, and the vault enforces the daily limit on-chain.</p>
<pre>import { Wallet, JsonRpcProvider } from "ethers";
import { payingFetch } from "./payingFetch.mjs";
const wallet = new Wallet(AGENT_KEY, new JsonRpcProvider(RPC));
const pay = payingFetch({
  wallet, vault: VAULT,
  asset: "0x7E955252E15c84f5768B83c41a71F9eba181802F", // USDG on testnet
  network: "eip155:46630",
  maxPerPayment: 10_000n,                              // 0.01 USDG (6 decimals)
  payTo: [PAY_TO],                                     // optional allow-list
});
const res = await pay(API_URL);</pre><p>It refuses offers above <code>maxPerPayment</code> or to receivers outside <code>payTo</code> before any money moves. If the agent itself is compromised, the on-chain daily limit is what's left.</p>
<h2 id="contracts">Contracts</h2><div class="tablewrap"><table><tr><th>Contract</th><th>Does</th></tr><tr><td><code>PQSubscriptions</code></td><td>Pro and Team: USDG payments to the treasury, renewals, cancel, team members</td></tr><tr><td><code>PQVerifier</code></td><td>FIPS 204 ML-DSA-65 verification in the EVM, with or without precomputed tables</td></tr><tr><td><code>PQKeyStore</code></td><td>Stores public keys as contract code and precomputes ExpandA and NTT(t1·2^13) per key; permissionless</td></tr><tr><td><code>PQVault</code></td><td>EIP-712 <code>execute</code>, <code>rotateKey</code>, agent <code>setSession</code>/<code>spend</code>, ERC-1271</td></tr><tr><td><code>PQVaultFactory</code></td><td>Creates vaults that share one verifier</td></tr></table></div>
<h2 id="source">Deploy from source</h2><pre>npm install --legacy-peer-deps
npx hardhat test                                   # unit, fuzz-vs-noble, vault, x402
DEPLOYER_KEY=… npx hardhat run scripts/deploy.js --network testnet</pre><p>The deployer only pays gas. Use a fresh key made for testnet. The script writes the addresses to <code>deployments/46630.json</code>.</p>
<h2 id="network">Network details</h2><div class="tablewrap"><table><tr><th></th><th>Testnet</th><th>Mainnet</th></tr><tr><td>Chain ID</td><td>46630</td><td>4663</td></tr><tr><td>RPC</td><td><code>https://rpc.testnet.chain.robinhood.com/rpc</code></td><td><code>https://rpc.mainnet.chain.robinhood.com</code></td></tr><tr><td>Explorer</td><td>explorer.testnet.chain.robinhood.com</td><td>robinhoodchain.blockscout.com</td></tr><tr><td>USDG</td><td><code>0x7E955252E15c84f5768B83c41a71F9eba181802F</code></td><td><code>0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168</code></td></tr><tr><td>Status</td><td>Live, free test ETH</td><td>Beta, at most 0.05 ETH per vault</td></tr></table></div>
<h2 id="mainnet">Mainnet contracts</h2><p>Deployed on Robinhood Chain (4663). The source of each one is verified on Sourcify with an exact match, so the bytecode on chain is the code in the <a href="${B.github}">GitHub repo</a>.</p><div class="tablewrap"><table><tr><th>Contract</th><th>Address</th><th>Source</th></tr>${MAIN ? [["PQVaultFactory", "factory"], ["PQVerifier", "verifier"], ["PQKeyStore", "keyStore"], ["PQSubscriptions", "subscriptions"]].map(([n, k]) => `<tr><td>${n}</td><td><a href="https://robinhoodchain.blockscout.com/address/${MAIN[k]}"><code>${MAIN[k]}</code></a></td><td><a href="https://repo.sourcify.dev/4663/${MAIN[k]}">Verified, exact match</a></td></tr>`).join("") : ""}</table></div>${PROOF ? `
<h2 id="proof">Proof on mainnet</h2><p>One vault made through the factory and used end to end on Robinhood Chain on ${PROOF.date}. Anyone can open these on the explorer.</p><div class="tablewrap"><table><tr><th>Step</th><th>Transaction</th><th>What it shows</th></tr>
<tr><td>Vault created</td><td><a href="https://robinhoodchain.blockscout.com/tx/${PROOF.created}"><code>${PROOF.created.slice(0, 10)}…${PROOF.created.slice(-6)}</code></a></td><td>The factory deploys the vault and registers its ML-DSA-65 public key (1,952 bytes). <a href="https://robinhoodchain.blockscout.com/address/${PROOF.vault}">Vault</a>, source <a href="https://repo.sourcify.dev/4663/${PROOF.vault}">verified, exact match</a>.</td></tr>
<tr><td>Deposit</td><td><a href="https://robinhoodchain.blockscout.com/tx/${PROOF.deposit}"><code>${PROOF.deposit.slice(0, 10)}…${PROOF.deposit.slice(-6)}</code></a></td><td>Plain ETH sent to the vault address.</td></tr>
<tr><td>Signed send</td><td><a href="https://robinhoodchain.blockscout.com/tx/${PROOF.send}"><code>${PROOF.send.slice(0, 10)}…${PROOF.send.slice(-6)}</code></a></td><td>ETH leaves the vault only after the contract verifies a 3,309-byte ML-DSA-65 signature inside the EVM. Calldata ${PROOF.sendBytes.toLocaleString("en-US")} bytes, ${(PROOF.sendGas / 1e6).toFixed(2)}M gas, fee ${PROOF.sendFeeEth} ETH. It was submitted by a separate gas account, which cannot move funds on its own.</td></tr></table></div>` : ""}
<h2 id="privacy">Your data</h2><p>${B.name} has no accounts and no server that holds your keys. The wallet keeps your keys encrypted in the browser you use it in and sends only reads and transactions to the RPC under Settings. The website has no sign-up and no analytics; it loads fonts from Google Fonts and asks the public mainnet RPC for the gas price. The terminal agent sends your prompts and the files it reads to the model provider you pick.</p>
<h2 id="troubleshooting">Troubleshooting</h2><div class="tablewrap"><table><tr><th>It says</th><th>What to do</th></tr>
<tr><td>Wrong password for this wallet.</td><td>Check the password; nobody can reset it.</td></tr><tr><td>The gas account has too little ETH.</td><td>Send it ETH from the faucet, then try again.</td></tr><tr><td>Network unreachable, or the RPC is on the wrong chain.</td><td>Check your connection and the RPC under Settings.</td></tr><tr><td>The signed action expired.</td><td>Send it again; the expired signature can't be used.</td></tr><tr><td>The vault rejected the signature.</td><td>This wallet holds a key the vault no longer answers to. Restore the newest backup.</td></tr><tr><td>Over the agent's daily limit.</td><td>Raise the limit, or wait for the next day (UTC).</td></tr><tr><td>The receiving contract rejected it.</td><td>Nothing moved. Check the address and the amount.</td></tr><tr><td><code>${B.cli}</code>: command not found.</td><td>Open a new terminal so it picks up the PATH change.</td></tr><tr><td>The download doesn't match its checksum.</td><td>Run the install command again.</td></tr></table></div>
</article></div>`, `document.querySelectorAll("pre").forEach(p=>p.innerHTML=p.innerHTML.split("\${ORIGIN}").join(location.origin))`);

// ------------------------------------------------------------------ try + benchmark (bundled)
async function bundle(entry) { const r = await build({ entryPoints: [entry], bundle: true, minify: true, format: "iife", platform: "browser", target: "es2022", write: false, legalComments: "none" }); return r.outputFiles[0].text.replace(/<\/script/gi, "<\\/script"); }
const tryJs = await bundle("site/src/try.js"), benchJs = await bundle("site/src/bench.js");
const tryPage = page(`Try ML-DSA-65 · ${B.name}`, `Make a post-quantum key, sign a message and check it, all in your browser.`, `<section style="border:0;padding-top:64px"><div class="wrap" style="max-width:920px">
<div class="eyebrow">Playground</div><h1 style="font-size:52px">Sign something with ML-DSA-65.</h1><p class="lead" style="margin-top:14px">Make a key, sign a message and check the signature. It all runs in this page with @noble/post-quantum, the same library the wallet signs with. Nothing is sent anywhere.</p>
<div class="card" style="margin-top:34px"><span class="tag">1</span><h3>Make a key</h3><p>A random 32-byte seed becomes an ML-DSA-65 key pair. A vault stores the public half.</p><button class="btn sm" id="tKey" style="margin-top:14px">Make a key</button><p class="small muted" style="margin-top:12px" id="tKeyOut"></p></div>
<div class="card" style="margin-top:18px"><span class="tag">2</span><h3>Sign a message</h3><div style="display:flex;gap:8px;margin:12px 0;flex-wrap:wrap"><button class="btn ghost sm" data-msg="Send 0.001 ETH from my vault, valid for 30 minutes.">Send ETH</button><button class="btn ghost sm" data-msg="Let agent 0x3C44…93BC spend up to 5 USDG a day for 30 days.">Agent allowance</button><button class="btn ghost sm" data-msg="Replace my owner key with a new ML-DSA-65 key.">Rotate the key</button></div>
<textarea id="tMsg" rows="3" style="width:100%;padding:12px;border-radius:10px;border:1px solid var(--line2);background:#0b0c0f;color:var(--ink);font:15px Manrope,sans-serif">Send 0.001 ETH from my vault, valid for 30 minutes.</textarea>
<button class="btn sm" id="tSign" style="margin-top:12px">Sign</button><p class="small muted" style="margin-top:12px" id="tSigOut"></p><div class="bits" id="tBits" style="grid-template-columns:repeat(44,1fr)"></div></div>
<div class="card" style="margin-top:18px"><span class="tag">3</span><h3>Check it</h3><p>Anyone with the public key can check the signature. Change one bit, the message or the key, and it fails.</p><div style="display:flex;gap:8px;margin-top:14px;flex-wrap:wrap"><button class="btn sm" id="tVerify">Check signature</button><button class="btn ghost sm" id="tFlip">Flip one bit</button><button class="btn ghost sm" id="tOther">Use another key</button></div><p style="margin-top:14px;font-weight:700" id="tVerOut"></p></div>
<div class="tablewrap" style="margin-top:34px"><table><tr><th></th><th>ML-DSA-65</th><th>ECDSA (secp256k1)</th></tr><tr><td>Public key</td><td>1,952 bytes</td><td>33 bytes</td></tr><tr><td>Signature</td><td>3,309 bytes</td><td>65 bytes</td></tr><tr><td>Seed you back up</td><td>32 bytes</td><td>32 bytes</td></tr><tr><td>Safe against a large quantum computer</td><td>Designed to be (FIPS 204)</td><td>No</td></tr></table></div>
</div></section>`, tryJs);
const benchPage = page(`Benchmark · ${B.name}`, `Gas per vault action, and ML-DSA-65 timed against ECDSA in your browser.`, `<section style="border:0;padding-top:64px"><div class="wrap" style="max-width:980px">
<div class="eyebrow">Benchmark</div><h1 style="font-size:52px">What a post-quantum signature costs.</h1><p class="lead" style="margin-top:14px">Gas for each vault action, measured in the project's tests, and ML-DSA-65 timed against ECDSA on your own device.</p>
<h2 style="margin-top:50px;font-size:30px">Gas per action</h2><div class="tablewrap" style="margin-top:14px"><table><tr><th>Action</th><th class="n">Gas</th><th>Measured in</th></tr>${GAS.map((g) => `<tr><td>${g.label}</td><td class="n">${fmt(g.gas)}</td><td>${g.src}</td></tr>`).join("")}<tr><td>For scale: one ECDSA check (ecrecover)</td><td class="n">3,000</td><td>EVM precompile price</td></tr></table></div>
<p class="small muted" style="margin-top:12px">Whole-transaction gas from Hardhat receipts, including the 21,000 base cost and the calldata for the 3.3 KB signature. Every ML-DSA-65 signature is different, so the same action moves by a few thousand gas between runs.</p>
<h2 style="margin-top:50px;font-size:30px">Speed in your browser</h2><p class="soft">The same libraries the wallet uses, @noble/post-quantum and @noble/curves, timed on this device. Nothing is sent anywhere.</p><button class="btn" id="bRun" style="margin-top:16px">Run the benchmark</button>
<div class="tablewrap" style="margin-top:18px"><table><tr><th>Operation</th><th class="n">ML-DSA-65</th><th class="n">ECDSA (secp256k1)</th></tr><tr><td>Make a key</td><td class="n" id="b_k_pq">–</td><td class="n" id="b_k_ec">–</td></tr><tr><td>Sign a 32-byte digest</td><td class="n" id="b_s_pq">–</td><td class="n" id="b_s_ec">–</td></tr><tr><td>Check the signature</td><td class="n" id="b_v_pq">–</td><td class="n" id="b_v_ec">–</td></tr></table></div>
<h2 style="margin-top:50px;font-size:30px">How it was run</h2><p class="soft" style="margin-top:8px">Solidity 0.8.24, optimizer on (1 run), EVM version Cancun, Hardhat 2.22. The ML-DSA-65 verifier is cross-checked against @noble/post-quantum 0.7.1 on hundreds of random keys, messages and single-bit tampered signatures.</p>
</div></section>`, benchJs);

const TK = B.ticker || "$TOKEN";
const tokenomics = page(`Tokenomics · ${B.name}`, `What ${TK} is, where the plan money goes, and what is not promised.`, `<section style="border:0;padding-top:72px"><div class="wrap" style="max-width:1040px">
<div class="card" style="display:flex;gap:18px;align-items:center;flex-wrap:wrap"><span class="tag ${B.ca ? "ok" : "warn"}">${B.ca ? "live" : "not launched"}</span><div style="flex:1;min-width:240px"><h3 style="margin:0">${TK} contract</h3><p class="small">${B.ca ? "The official address, published here and only here." : "The official address will appear here, and only here. Any token using the name today is not ours."}</p></div>${B.ca ? `<button class="ca" data-copy="${B.ca}">${B.ca}</button><a class="btn ghost sm" href="https://explorer.mainnet.chain.robinhood.com/token/${B.ca}" target="_blank" rel="noopener">Explorer</a>` : ""}</div>
<div class="eyebrow" style="margin-top:56px">Tokenomics</div><h1>The vault came first.</h1><p class="lead">${TK} is the community token of ${B.name}. The product works without it: the wallet, the vault and the free shared key cost nothing, and Pro and Team are paid in USDG.</p>
<div class="grid g3" style="margin-top:40px">
 <div class="card"><span class="tag">Supply</span><h3 style="font-size:52px;font-weight:400;letter-spacing:-.05em;margin-top:18px">Fixed</h3><h3>Minted once</h3><p>${TK} launches on Pons, Robinhood Chain. The whole supply is minted at launch and the exact number is shown on the explorer.</p></div>
 <div class="card"><span class="tag ok">Revenue</span><h3 style="font-size:52px;font-weight:400;letter-spacing:-.05em;margin-top:18px">USDG</h3><h3>Plans pay the treasury</h3><p>Pro (20 USDG) and Team (100 USDG) are charged from the vault every 30 days by the subscription contract, straight to the treasury.</p></div>
 <div class="card"><span class="tag warn">Burns</span><h3 style="font-size:52px;font-weight:400;letter-spacing:-.05em;margin-top:18px">Public</h3><h3>Every one posted</h3><p>When the team buys back or burns ${TK}, it is done from a known wallet and the transaction is posted. No burn is automatic.</p></div></div>
</div></section>
<section><div class="wrap" style="max-width:1040px"><div class="eyebrow">What is on-chain today</div><h2>Code, not promises.</h2>
<div class="tablewrap" style="margin-top:30px"><table><tr><th>Part</th><th>Status</th><th>What it does</th></tr>
<tr><td>Vault + ML-DSA-65 verifier</td><td>Built, tested</td><td>Moves funds only on a valid post-quantum signature</td></tr>
<tr><td>Agent allowance + x402</td><td>Built, tested</td><td>Lets an agent pay APIs inside a daily cap</td></tr>
<tr><td>Pro / Team subscriptions</td><td>Built, tested</td><td>Charges USDG every 30 days to the treasury</td></tr>
<tr><td>${TK} staking</td><td>Not built</td><td>None. There is no staking and no yield.</td></tr>
<tr><td>Automatic buyback or burn</td><td>Not built</td><td>None. Any burn is a manual, public transaction.</td></tr></table></div>
<div class="card" style="margin-top:22px"><h3>Good to know</h3><ul class="soft" style="padding-left:18px;margin-top:10px;display:grid;gap:6px"><li>You never need ${TK} to use ${B.name}.</li><li>Holding ${TK} gives no share of revenue, no yield and no vote.</li><li>Nothing here promises a price, and nothing here is investment advice.</li></ul></div>
</div></section>`);
const legal = (t, body) => page(`${t} · ${B.name}`, t, `<section style="border:0;padding-top:64px"><div class="wrap" style="max-width:820px"><div class="eyebrow">Legal</div><h1 style="font-size:46px">${t}</h1><div class="soft" style="margin-top:20px;display:grid;gap:14px">${body}</div></div></section>`);
const privacy = legal("Privacy Policy", `<p>${B.name} has no accounts and collects no personal data. The wallet keeps your keys encrypted in your browser and talks only to the Robinhood Chain RPC you choose. The website has no analytics; it loads fonts from Google Fonts and reads the public mainnet gas price.</p><p>The terminal agent sends your prompts and the files it reads to the model provider you pick. When you use the shared key, those requests pass through our server, which counts them per IP address for the daily limit and does not store their content.</p>`);
const refunds = legal("Refund Policy", `<p>${B.name} gives the wallet and the vault away for free. Pro and Team are paid plans; this is how refunds for them work.</p>
<h3 style="color:var(--ink);margin-top:14px">Today</h3><p>The wallet, the vault and the contracts are free. Pro and Team are paid in USDG from your vault, every 30 days until you cancel.</p>
<h3 style="color:var(--ink);margin-top:14px">Network fees can't be refunded</h3><p>Gas is paid to Robinhood Chain, not to us, and on-chain transactions are final. We can't refund gas or reverse a transfer, including one sent to the wrong address.</p>
<h3 style="color:var(--ink);margin-top:14px">Pro and Team</h3><ul style="padding-left:20px;display:grid;gap:8px"><li><b>Cancel at any time.</b> Your plan keeps working until the end of the period you paid for and isn't renewed.</li><li><b>14 days to change your mind.</b> Ask within 14 days of your first payment, or of a yearly renewal, and you get the full amount back.</li><li><b>Gas already spent stays spent.</b> With Pro our relayer pays gas for your actions; gas it already paid isn't refundable.</li><li><b>Price changes are announced first.</b> A new price applies only from your next renewal.</li></ul>
<h3 style="color:var(--ink);margin-top:14px">Changes</h3><p>If this policy changes, this page changes with it. A change never takes away a refund you were already entitled to.</p>`);
const terms = legal("Terms of Service", `<p>${B.name} is beta software provided as is, without warranty. The vault and its verifier have not been audited. You are responsible for your keys, your backups and your funds; nobody can recover a lost key or password.</p><p>On mainnet, keep at most 0.05 ETH in a vault during the beta. Nothing on this site is investment advice.</p>`);

mkdirSync("site/dist", { recursive: true });
const out = { "index.html": landing({ B, GAS, REL, PRICE, PROOF }), "overview.html": `<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=/"><link rel="canonical" href="/"><title>${B.name}</title><a href="/">${B.name}</a>`, "docs.html": docs, "try.html": tryPage, "benchmark.html": benchPage, "tokenomics.html": tokenomics, "privacy.html": privacy, "terms.html": terms, "refunds.html": refunds };
for (const [f, html] of Object.entries(out)) writeFileSync(`site/dist/${f}`, html);
copyFileSync("site/style.css", "site/dist/style.css");
writeFileSync("site/dist/favicon.svg", `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 64 64"><image width="64" height="64" href="data:image/png;base64,${readFileSync("site/media/favicon-64.png").toString("base64")}"/></svg>`);
if (existsSync("site/media")) { mkdirSync("site/dist/media", { recursive: true }); for (const f of readdirSync("site/media")) copyFileSync(`site/media/${f}`, `site/dist/media/${f}`); }
if (existsSync("dist/wallet.html")) copyFileSync("dist/wallet.html", "site/dist/wallet.html");
console.log("site built:", Object.keys(out).join(", "));
