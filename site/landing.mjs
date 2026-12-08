// Home page: a blackish-indigo frame around a pale stage with a velvet-and-ceramic-shield loop, then two dark panels
// (standards marquee, three service cards with live 3D icons). Built by site/build.mjs; media in /media (rendered in
// Blender by art/hero.py and art/icons.py). Lenis 1.1.13 is inlined. Every size is in --u (1440x900 design frame).
import { readFileSync } from "node:fs";
export function landing({ B, GAS, REL = { files: [] }, PRICE = { ethUsd: 1600, gwei: 0.02, date: "" }, PROOF = null }) {
  const NAME = B.name, UP = NAME.toUpperCase();
  const g = (k) => GAS.find((x) => x.k === k).gas;
  const mil = (n) => (n / 1e6).toFixed(2) + "M";
  const agentK = Math.round(g("agent") / 1000);
  const LENIS = readFileSync("node_modules/lenis/dist/lenis.min.js", "utf8").replace(/\/\/# sourceMappingURL=.*$/m, "");
  const arrow = (c = "currentColor") => `<svg viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h13M13 6l6 6-6 6"/></svg>`;
  const keyhole = `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#fff" d="M12 4.2a4.2 4.2 0 0 0-2 7.9L8.7 19.8h6.6L14 12.1a4.2 4.2 0 0 0-2-7.9z"/></svg>`;
  const layers = `<svg class="layers" viewBox="0 0 75 80" aria-hidden="true"><defs>
    <linearGradient id="gb" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fbf3b8"/><stop offset="1" stop-color="#efdc84"/></linearGradient>
    <linearGradient id="gm" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8c87ec"/><stop offset="1" stop-color="#6b66d4"/></linearGradient>
    <linearGradient id="gt" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#c4c1fb"/><stop offset="1" stop-color="#9e99f0"/></linearGradient></defs>
    ${[[0, "gb", "#e2cd6c"], [-16, "gm", "#5b56c2"], [-36, "gt", "#8a85e6"]].map(([d, f, s]) => `<path d="M2 ${58 + d}L37.5 ${72 + d}L73 ${58 + d}V${63 + d}L37.5 ${77 + d}L2 ${63 + d}Z" fill="${s}"/><path d="M37.5 ${44 + d}L73 ${58 + d}L37.5 ${72 + d}L2 ${58 + d}Z" fill="url(#${f})"/>`).join("")}</svg>`;
  // standards we use, each with a simple mark (no invented partners)
  const STD = [
    ["FIPS 204", `<path d="M22 4 38 10v12c0 9-7 16-16 19C13 38 6 31 6 22V10z" fill="none" stroke="#eceaf4" stroke-width="4"/><path d="M15 22l5 5 9-10" fill="none" stroke="#eceaf4" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>`],
    ["ML-DSA", `${[0, 1, 2].flatMap((j) => [0, 1, 2].map((i) => `<circle cx="${10 + i * 12 + (j % 2) * 6 - 3}" cy="${10 + j * 12}" r="4" fill="#eceaf4" opacity="${(i + j) % 2 ? .7 : 1}"/>`)).join("")}`],
    ["EIP-712", `<rect x="6" y="8" width="32" height="28" rx="5" fill="none" stroke="#eceaf4" stroke-width="4"/><path d="M13 18h18M13 26h11" stroke="#eceaf4" stroke-width="4" stroke-linecap="round"/>`],
    ["x402", `<path d="M8 22a14 14 0 1 1 28 0" fill="none" stroke="#eceaf4" stroke-width="4.5" stroke-linecap="round"/><path d="M15 22a7 7 0 1 1 14 0" fill="none" stroke="#eceaf4" stroke-width="4.5" stroke-linecap="round" opacity=".75"/><circle cx="22" cy="30" r="4" fill="#eceaf4"/>`],
    ["Robinhood", `<path d="M22 4l16 9v18l-16 9-16-9V13z" fill="none" stroke="#eceaf4" stroke-width="4.5" stroke-linejoin="round"/><circle cx="22" cy="22" r="5" fill="#eceaf4"/>`],
  ];
  const CARDS = [
    ["/01", "Keys made<br>at home", `An ML-DSA-65 key made in the wallet on your computer and kept encrypted with your password.`, "/docs#create", 109],
    ["/02", "Checked<br>on chain", `The vault re-verifies every signature in Solidity, about ${mil(g("send"))} gas per owner action.`, "/docs#contracts", 690],
    ["/03", "Agents on<br>a budget", `Give an AI agent a daily allowance for x402 APIs, about ${agentK}k gas a payment. It never touches the vault.`, "/docs#allowance", 1280],
  ];
  const POSX = [7.79, 49.29, 91.43];
  const fmt = (n) => n.toLocaleString("en-US"), usd = (x) => { const v = x * PRICE.gwei * 1e-9 * PRICE.ethUsd; return v < 0.01 ? "$" + v.toFixed(4) : "$" + v.toFixed(2); };
  const maxGas = Math.max(...GAS.map((x) => x.gas));
  const STEPS = [
    ["Sign the action", "Your ML-DSA-65 key signs a 32-byte EIP-712 digest of the target, amount, calldata, gas, nonce and a 30-minute deadline."],
    ["Anyone submits it", "A relayer, or your own gas account, sends the transaction and pays the gas. Submitting gives no authority."],
    ["The contract verifies", "The vault checks the 3,309-byte signature against your stored 1,952-byte public key, inside the EVM."],
    ["The call runs", "With exactly the gas you signed for. The nonce moves on, so the signature can't be used twice."],
  ];
  const KEYS = [
    ["ML-DSA-65", "", "Owner key", "Moves any amount and changes settings. A 32-byte seed only you hold. Each signature names the chain, the vault and a deadline."],
    ["same address", "ok", "Key rotation", "Sign once with the old key to install a new one. Old signatures stop working right away, and nothing has to move."],
    ["capped", "warn", "Agent allowance", "An everyday key that sends one asset up to a daily limit until an end date. If it leaks, at most the daily limit can go until you revoke it."],
    ["no power", "err", "Relayers", "Anyone can submit your signed action and pay its gas. They can't change the amount, the receiver or the gas it gets."],
  ];
  const USES = [
    ["AI agents", "Fund a vault, give your agent an allowance in USDG and let it pay x402 APIs. The daily limit is enforced on chain, whatever the agent is told."],
    ["Long-term holdings", "Savings that sit behind a key built for the era after ECDSA. Nothing else can sign for them."],
    ["Gasless signing", "Sign on an offline machine and let any connected machine or service submit it and pay the gas."],
  ];
  const LIMITS = [
    ["out of scope", "", "The chain itself", `Robinhood Chain's sequencer, bridge and Ethereum still use ECDSA. ${NAME} secures your account, not the network under it.`],
    ["capped", "warn", "The agent key", "It's an ordinary key. If it leaks, at most the daily allowance can go each day until you revoke it."],
    ["no recovery", "err", "A lost owner key", "There's no recovery contract and no guardian. Keep the backup file somewhere other than this computer."],
    ["beta", "warn", "Beta code", "The vault and its verifier are new and not audited yet. Use testnet, or the mainnet beta with at most 0.05 ETH in a vault."],
  ];
  const PLANS = [
    ["Free", "$0", "", "available now", "ok", "Everything that ships today. You pay your own gas.", ["Wallet for Windows, macOS, Linux and the browser", "ML-DSA-65 vault, verified on chain", "Key rotation on the same address", "Agent allowance for x402 payments", "Terminal agent, 20 shared requests a day"], ["Download", "#terminal"]],
    ["Pro", "$20", "/ 30 days", "pay in USDG", "", "For people who use their vault every day.", ["Our relayer sends your signed actions and pays the gas, up to 0.005 ETH a period (about 60 actions)", "Alerts in Discord or any webhook when your vault moves funds", "Terminal agent: up to 200 shared requests a day", "Cancel any time, the paid time stays"], ["Subscribe in the wallet", "/wallet"]],
    ["Team", "$100", "/ 30 days", "pay in USDG", "", "For teams that run several vaults and agents.", ["5 vaults on one plan", "Relayer gas up to 0.025 ETH a period (about 330 actions), shared", "Alerts for every vault on the team", "Terminal agent: up to 1,000 shared requests a day"], ["Subscribe in the wallet", "/wallet"]],
  ];
  const PROV = [["Anthropic", "ANTHROPIC_API_KEY", "Shared key"], ["Google Gemini", "GEMINI_API_KEY", "Needs your key"], ["NVIDIA", "NVIDIA_API_KEY", "Shared key"], ["OpenAI", "OPENAI_API_KEY", "Needs your key"], ["OpenRouter", "OPENROUTER_API_KEY", "Needs your key"], ["Ollama", "None", "Free, local"]];
  const FAQ = [
    ["Do I need an account?", "No. The wallet is one HTML file that runs in your browser and makes your keys on your computer. There's nothing to sign up for."],
    ["Where are my keys kept?", "In your browser's storage on this computer, encrypted with your password (scrypt and AES-256-GCM), and in the backup file the wallet asks you to save."],
    ["What if I forget my password or lose this computer?", "Nobody can reset the password. Your backup file and its password restore the wallet on any computer. Without both, the funds can't be recovered."],
    ...(PROOF ? [["Has it been used on mainnet?", `Yes. A vault was made through the factory and sent ETH on Robinhood Chain on ${PROOF.date}, with the ML-DSA-65 signature checked by the contract (<a href="https://robinhoodchain.blockscout.com/tx/${PROOF.send}">the signed send</a>). Every contract's source is verified on Sourcify with an exact match. The full list is in <a href="/docs#proof">the guide</a>.`]] : []),
    ["Which network does it use?", "Robinhood Chain Testnet (chain 46630), and Robinhood Chain mainnet (chain 4663) as a beta. During the beta the wallet warns above 0.05 ETH in a vault."],
    ["What does it cost?", `The wallet is free. Creating and registering a vault takes a few transactions. After that each owner action uses about ${mil(g("send"))} gas, around ${usd(g("send"))} at mainnet prices.`],
    ["Why is there a separate gas account?", "The chain only takes fees from ordinary ECDSA accounts. The gas account pays fees for your signed actions and can't move vault funds."],
    ["What can an AI agent do with an allowance?", "Send one asset from the vault, up to a daily limit, until the end date you set. If its key leaks, at most the daily limit can go each day until you revoke it."],
    ["How do Pro and Team work?", "Open the wallet, pick a plan on the Plan card and sign twice: an approval for USDG, then the subscription. The relayer, alerts and the higher agent limit switch on at once. Our keeper renews every 30 days; cancel in the wallet and you keep the time you paid for."],
    ["Can I change my owner key?", "Yes. Rotation installs a new ML-DSA-65 key and keeps the same address, funds and allowance. Download a new backup afterwards."],
  ];
  const agentFiles = REL.files.filter((f) => f.kind === "agent");
  const FACTS = ["One asset and one daily limit, reset at 00:00 UTC", "An end date you choose", "Revoke it with one owner signature", "Pays only the receivers you list", `About ${agentK}k gas per payment`];
  const tick = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const wallets = REL.files.filter((f) => f.kind === "wallet");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${NAME} · quantum-safe vault</title><meta name="description" content="${NAME} keeps your vault behind an ML-DSA-65 key made on your own computer. The contract checks every signature on Robinhood Chain, and AI agents spend from a capped allowance.">
<meta property="og:title" content="${NAME} · quantum-safe vault"><meta name="theme-color" content="#100c20"><link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/media/apple-touch-icon.png">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400..600&display=swap" rel="stylesheet">
<style>
:root{--page:#fcfcfc;--frame:#100c20;--stage:#e8e8e8;--ink:#141123;--lilac:#a9a5f3;--indigo:#9898ea;--butter:#f8ec9e;--muted:#5d5b66;--soft:#b7b5c6;--outline:rgba(196,193,255,.5);--u:calc(100vw/1600)}
*{box-sizing:border-box;margin:0;padding:0}html{background:var(--page)}html.lenis,html.lenis body{height:auto}.lenis.lenis-smooth{scroll-behavior:auto!important}
body{font-family:Inter,system-ui,sans-serif;color:var(--ink);-webkit-font-smoothing:antialiased;background:var(--page)}a{color:inherit;text-decoration:none}button{font:inherit;color:inherit;background:none;border:0;cursor:pointer}
.u{width:calc(var(--n)*var(--u))}
/* hero */
.frame{position:relative;margin:calc(10*var(--u)) calc(15*var(--u)) 0;height:calc(835*var(--u));background:var(--frame);border-radius:calc(30*var(--u))}
.stage{position:absolute;left:calc(31*var(--u));top:calc(26*var(--u));right:calc(32*var(--u));bottom:calc(35*var(--u));background:var(--stage);border-radius:calc(34*var(--u));overflow:hidden}
.media,.head{translate:max(0px,calc((100vw - 1440*var(--u)) / 2)) 0}
.media{position:absolute;left:calc(-98*var(--u));top:calc(-8*var(--u));width:calc(905*var(--u));height:calc(905*var(--u))}
.media video,.media img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;-webkit-mask-image:linear-gradient(to right,#000 82%,transparent 99%);mask-image:linear-gradient(to right,#000 82%,transparent 99%)}
.tab{position:absolute;background:var(--frame);z-index:2}
.t-logo{left:calc(31*var(--u));top:calc(26*var(--u));width:calc(250*var(--u));height:calc(90*var(--u));border-bottom-right-radius:calc(40*var(--u))}
.t-right{right:calc(32*var(--u));top:calc(26*var(--u));width:calc(343*var(--u));height:calc(86*var(--u));border-bottom-left-radius:calc(40*var(--u))}
.fil{position:absolute;width:calc(32*var(--u));height:calc(32*var(--u));z-index:2;--r:calc(32*var(--u))}
.f1{left:calc(281*var(--u));top:calc(26*var(--u));background:radial-gradient(circle at 100% 100%,transparent calc(var(--r) - .5px),var(--frame) var(--r))}
.f2{left:calc(31*var(--u));top:calc(116*var(--u));background:radial-gradient(circle at 100% 100%,transparent calc(var(--r) - .5px),var(--frame) var(--r))}
.f3{right:calc(375*var(--u));top:calc(26*var(--u));background:radial-gradient(circle at 0 100%,transparent calc(var(--r) - .5px),var(--frame) var(--r))}
.f4{right:calc(32*var(--u));top:calc(112*var(--u));background:radial-gradient(circle at 0 100%,transparent calc(var(--r) - .5px),var(--frame) var(--r))}
.logo{position:absolute;left:calc(47*var(--u));top:calc(50*var(--u));z-index:3;display:flex;align-items:center;gap:calc(13*var(--u));color:#fff;font-size:calc(24*var(--u));font-weight:500;letter-spacing:.005em}
.mark{width:calc(40*var(--u));height:calc(40*var(--u));background:#fff;-webkit-mask:url(/media/logo-mark.png) center/contain no-repeat;mask:url(/media/logo-mark.png) center/contain no-repeat;display:block}.mark svg{display:none}
.navpill{position:absolute;left:calc(302*var(--u));width:calc(712*var(--u));top:calc(50*var(--u));height:calc(47*var(--u));border:1px solid var(--ink);border-radius:999px;display:flex;align-items:center;justify-content:space-evenly;z-index:3;font-size:calc(16*var(--u))}
.navpill a{transition:opacity .25s}.navpill a:hover{opacity:.55}
.tr{position:absolute;right:calc(43*var(--u));top:calc(46*var(--u));display:flex;gap:calc(23*var(--u));z-index:3}
.pl{display:inline-flex;align-items:center;gap:calc(10*var(--u));height:calc(44*var(--u));padding:0 calc(19*var(--u));color:#fff;font-size:calc(16*var(--u));border-radius:999px}
.pl.lang{border:1px solid rgba(255,255,255,.35)}.pl.lang svg{width:calc(9*var(--u))}
.pl.cta{border:calc(1.5*var(--u)) solid #fff;padding-left:calc(14*var(--u))}
.circ{display:grid;place-items:center;border-radius:50%;flex:none}.circ svg{width:52%;height:52%}
.pl.cta .circ{width:calc(23*var(--u));height:calc(23*var(--u));background:#fff}
.head{position:absolute;left:calc(716*var(--u));top:calc(250*var(--u));width:calc(640*var(--u));z-index:3}
h1{font-size:calc(76*var(--u));font-weight:400;line-height:calc(88*var(--u));letter-spacing:-.05em;white-space:nowrap}
h1 .l2{display:flex;gap:calc(14*var(--u))}.layers{width:calc(64*var(--u));height:calc(68*var(--u));margin-top:calc(6*var(--u));flex:none}
.crow{display:flex;align-items:center;margin-top:calc(70*var(--u));height:calc(30*var(--u));font-size:calc(19*var(--u))}
.crow .circ{width:calc(27*var(--u));height:calc(27*var(--u));background:var(--ink);margin:0 calc(14*var(--u)) 0 calc(1*var(--u))}
.crow .sr{width:calc(237*var(--u));height:1px;background:rgba(20,17,35,.22);margin-left:calc(30*var(--u))}
.full{width:calc(455*var(--u));height:1px;background:rgba(20,17,35,.42);margin-top:calc(13*var(--u))}
.hca{display:inline-flex;align-items:center;gap:calc(10*var(--u));margin-top:calc(18*var(--u));max-width:calc(470*var(--u));height:calc(38*var(--u));padding:0 calc(6*var(--u)) 0 calc(6*var(--u));border-radius:99px;background:#fff;border:1px solid rgba(20,17,35,.14);font-size:calc(13.5*var(--u));color:var(--ink);cursor:pointer;box-shadow:0 calc(6*var(--u)) calc(18*var(--u)) rgba(20,17,35,.08)}
.hca .k{display:grid;place-items:center;height:calc(26*var(--u));padding:0 calc(10*var(--u));border-radius:99px;background:var(--frame);color:#fff;font-weight:600;font-size:calc(12*var(--u))}
.hca .v{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.hca .c{height:calc(26*var(--u));display:grid;place-items:center;padding:0 calc(12*var(--u));border-radius:99px;background:var(--lilac);font-weight:600;font-size:calc(12.5*var(--u))}
.hca.soon{cursor:default}.hca.soon .v{font-family:inherit;color:var(--muted)}
.hp{margin-top:calc(19*var(--u));width:calc(428*var(--u));font-size:calc(20.5*var(--u));line-height:calc(27*var(--u));color:var(--muted);letter-spacing:-.01em}
/* panels */
.panel{position:relative;margin:calc(15*var(--u)) calc(15*var(--u)) 0;background:var(--frame);border-radius:calc(30*var(--u));color:#fff;overflow:hidden}
#partners{height:calc(717*var(--u))}#services{height:calc(455*var(--u) + (100vw - 198*var(--u)) * .4011);margin-bottom:calc(15*var(--u))}
.ph{position:absolute;left:calc(66*var(--u));top:calc(84*var(--u))}
.ph h2{font-size:calc(79*var(--u));font-weight:400;line-height:calc(96*var(--u));letter-spacing:-.04em;white-space:nowrap}
.hair{position:absolute;left:calc(66*var(--u));right:calc(67*var(--u));top:calc(187*var(--u));height:1px;background:rgba(255,255,255,.26)}
.pp{position:absolute;left:calc(66*var(--u));top:calc(213*var(--u));width:calc(548*var(--u));font-size:calc(21.4*var(--u));line-height:calc(27*var(--u));color:var(--soft);letter-spacing:-.01em}
.plink{position:absolute;left:calc(66*var(--u));top:calc(343*var(--u));display:flex;align-items:center;gap:calc(14*var(--u));font-size:calc(21*var(--u))}
.plink .circ{width:calc(30*var(--u));height:calc(30*var(--u));background:#fff}
.mq{position:absolute;left:0;right:0;top:calc(443*var(--u));height:calc(175*var(--u))}
.track{display:flex;gap:calc(23*var(--u));width:max-content;will-change:transform}
.lc{width:calc(265*var(--u));height:calc(175*var(--u));border:calc(1.5*var(--u)) solid rgba(255,255,255,.5);border-radius:calc(16*var(--u));display:flex;align-items:center;justify-content:center;gap:calc(12*var(--u));flex:none}
.lc svg{width:calc(44*var(--u));height:calc(44*var(--u))}.lc b{font-size:calc(36*var(--u));font-weight:500;letter-spacing:-.02em;color:#eceaf4}
#services .ph{left:calc(62*var(--u));top:calc(37*var(--u))}#services .ph h2{font-size:calc(76.5*var(--u))}
#services .hair{left:calc(62*var(--u));right:auto;width:calc(548*var(--u));top:calc(138*var(--u))}
#services .pp{left:calc(62*var(--u));top:calc(167*var(--u))}
#services .plink{left:calc(64*var(--u));top:calc(279*var(--u));gap:calc(12*var(--u))}#services .plink .circ{width:calc(28*var(--u));height:calc(28*var(--u))}
.cards{position:absolute;left:calc(52*var(--u));right:calc(52*var(--u));top:calc(358*var(--u));display:grid;grid-template-columns:repeat(3,1fr);gap:calc(32*var(--u))}
/* card */
.card{position:relative;aspect-ratio:418/503;container-type:inline-size;outline:none}
.face{position:absolute;inset:0;border-radius:4.8cqw;transition:opacity .57s linear(0,.01,.04,.09,.18,.28,.40,.52,.62,.70,.77,.82,.87,.91,.94,.96,.98,.99,1)}
.base{border:max(1px,.36cqw) solid var(--outline)}
.fill{background:var(--butter);color:var(--ink);opacity:0}
.card:hover .fill,.card.on .fill,.card:focus-visible .fill{opacity:1}.card:hover .base,.card.on .base,.card:focus-visible .base{opacity:0}
.num{position:absolute;left:-.36cqw;top:-.36cqw;width:21.5cqw;height:12.7cqw;border-right:max(1px,.36cqw) solid var(--outline);border-bottom:max(1px,.36cqw) solid var(--outline);border-bottom-right-radius:4.3cqw;display:grid;place-items:center;color:var(--lilac);font-size:5.4cqw;letter-spacing:-.02em}
.fill .num{border-color:rgba(20,17,35,.75);color:var(--ink)}
.card h3{position:absolute;left:0;right:0;top:63cqw;text-align:center;font-size:7.25cqw;line-height:8.6cqw;font-weight:500;letter-spacing:-.04em}
.base h3{color:#fff}
.lm{position:absolute;left:0;right:0;top:106.5cqw;display:flex;justify-content:center;align-items:center;gap:2.9cqw;font-size:5.05cqw;color:var(--lilac)}
.lm .circ{width:6cqw;height:6cqw;background:var(--lilac)}
.fill .lm{color:var(--ink)}.fill .lm .circ{background:var(--ink)}
.desc{position:absolute;left:12cqw;right:12cqw;top:87cqw;text-align:center;font-size:4.35cqw;line-height:6.1cqw}
.icon{position:absolute;z-index:2;pointer-events:none;left:50%;transform:translateX(-50%);top:6.5cqw;width:58.6cqw;height:58.6cqw;-webkit-mask-image:radial-gradient(closest-side,#000 72%,transparent 100%);mask-image:radial-gradient(closest-side,#000 72%,transparent 100%);
  background-image:url(/media/icons-poster.webp);background-size:369.2% auto;background-repeat:no-repeat}
.icon.live{background:none}.card:hover .icon,.card.on .icon{background-image:none}
.feed{position:fixed;left:0;top:0;width:2px;height:2px;opacity:.01;pointer-events:none}
footer{display:flex;justify-content:space-between;flex-wrap:wrap;gap:calc(16*var(--u));padding:calc(28*var(--u)) calc(40*var(--u)) calc(36*var(--u));font-size:calc(15*var(--u));color:var(--muted)}footer nav{display:flex;gap:calc(26*var(--u));flex-wrap:wrap}footer a:hover{color:var(--ink)}
/* entrances */
html.anim .ph:not(.in) h2{visibility:hidden}html.anim .panel .pp,html.anim .panel .plink{opacity:0}html.anim .card:not(.in){visibility:hidden}
@media (prefers-reduced-motion:reduce){.face{transition:none}html.anim .ph h2,html.anim .card{visibility:visible!important}html.anim .panel .pp,html.anim .panel .plink{opacity:1!important}}
/* small screens */
@media (max-width:820px){
  .media,.head{translate:none}
  .frame{margin:calc(6*var(--u)) calc(6*var(--u)) 0;border-radius:calc(24*var(--u));padding:calc(60*var(--u)) calc(8*var(--u)) calc(52*var(--u));height:auto}
  .stage{position:relative;left:auto;top:auto;right:auto;bottom:auto;border-radius:calc(24*var(--u));padding:calc(74*var(--u)) calc(18*var(--u)) 0;display:flex;flex-direction:column}
  .tab,.fil{display:none}.logo{left:calc(18*var(--u));top:calc(17*var(--u));font-size:calc(18*var(--u))}.mark{width:calc(30*var(--u));height:calc(30*var(--u))}
  .tr{right:calc(14*var(--u));top:calc(13*var(--u))}.pl.lang{display:none}.pl.cta{height:calc(34*var(--u));font-size:calc(13.5*var(--u))}.pl.cta .circ{width:calc(19*var(--u));height:calc(19*var(--u))}
  .navpill{left:calc(24*var(--u));right:calc(24*var(--u));width:auto;top:calc(76*var(--u));height:calc(40*var(--u));font-size:calc(13.5*var(--u))}
  .head{position:relative;left:auto;top:auto;width:auto;order:1}h1{font-size:calc(39*var(--u));line-height:calc(45*var(--u))}h1 .l2{gap:calc(10*var(--u))}.layers{width:calc(34*var(--u));height:calc(36*var(--u))}
  .crow{margin-top:calc(30*var(--u));font-size:calc(16*var(--u))}.crow .circ{width:calc(24*var(--u));height:calc(24*var(--u))}.crow .sr{flex:1;max-width:calc(160*var(--u));margin-left:calc(22*var(--u))}
  .full{width:100%}.hp{width:auto;font-size:calc(16*var(--u));line-height:calc(22*var(--u))}
  .media{position:relative;order:2;left:auto;top:auto;width:auto;height:calc(330*var(--u));margin:0 calc(-18*var(--u))}
  .media video,.media img{width:calc(430*var(--u));height:calc(430*var(--u));left:50%;top:calc(-50*var(--u));transform:translateX(-50%);-webkit-mask-image:none;mask-image:none}
    .panel{margin:calc(8*var(--u)) calc(6*var(--u)) 0;border-radius:calc(24*var(--u));padding:calc(46*var(--u)) calc(20*var(--u)) calc(48*var(--u));height:auto!important}
  .ph,.hair,.pp,.plink,.mq,.cards,#services .ph,#services .hair,#services .pp,#services .plink{position:relative;left:auto!important;right:auto!important;top:auto!important}
  .ph h2{font-size:calc(44*var(--u));line-height:calc(52*var(--u));white-space:normal}#services .ph h2{font-size:calc(40*var(--u));line-height:calc(46*var(--u))}
  .hair,#services .hair{width:100%;margin:calc(18*var(--u)) 0}.pp{width:auto;max-width:calc(520*var(--u));font-size:calc(16*var(--u));line-height:calc(22*var(--u))}
  .plink{margin-top:calc(20*var(--u));font-size:calc(16*var(--u))}.plink .circ{width:calc(26*var(--u));height:calc(26*var(--u))}
  .mq{margin:calc(30*var(--u)) calc(-20*var(--u)) 0;height:calc(112*var(--u))}.track{gap:calc(14*var(--u))}.lc{width:calc(170*var(--u));height:calc(112*var(--u));border-radius:calc(12*var(--u))}.lc b{font-size:calc(23*var(--u))}.lc svg{width:calc(28*var(--u));height:calc(28*var(--u))}
  .cards{margin-top:calc(30*var(--u));grid-template-columns:1fr;gap:calc(16*var(--u))}
  footer{font-size:calc(13*var(--u));padding:calc(20*var(--u))}}
@media (min-width:560px) and (max-width:820px){.cards{grid-template-columns:1fr 1fr}.cards .card:last-child{grid-column:span 2;width:50%;justify-self:center}}
/* flow panels */
.fp{position:relative;margin:calc(15*var(--u)) calc(15*var(--u)) 0;border-radius:calc(30*var(--u));padding:calc(84*var(--u)) calc(66*var(--u)) calc(80*var(--u));overflow:hidden}
.fp.dark{background:var(--frame);color:#fff}.fp.light{background:var(--stage);color:var(--ink)}.fp.butter{background:var(--butter);color:var(--ink)}
.fh h2{font-size:calc(79*var(--u));font-weight:400;line-height:calc(90*var(--u));letter-spacing:-.04em}
.fhair{height:1px;margin:calc(22*var(--u)) 0 calc(24*var(--u));background:rgba(255,255,255,.26)}.light .fhair,.butter .fhair{background:rgba(20,17,35,.28)}
.fp .pp{position:static;width:auto;max-width:calc(640*var(--u))}.light .pp,.butter .pp{color:var(--muted)}.butter .pp{color:#4a4636}
.steps{display:grid;grid-template-columns:repeat(4,1fr);gap:calc(32*var(--u));margin-top:calc(64*var(--u))}
.step{border-top:1px solid var(--outline);padding-top:calc(22*var(--u))}.sn{font-size:calc(48*var(--u));color:var(--lilac);letter-spacing:-.04em}
.step h3{font-size:calc(27*var(--u));font-weight:500;letter-spacing:-.03em;margin:calc(26*var(--u)) 0 calc(12*var(--u))}.step p{font-size:calc(17*var(--u));line-height:calc(25*var(--u));color:var(--soft)}
.gas{margin-top:calc(56*var(--u));display:grid;gap:calc(4*var(--u))}
.gr{display:grid;grid-template-columns:calc(420*var(--u)) 1fr calc(150*var(--u)) calc(110*var(--u));align-items:center;gap:calc(28*var(--u));padding:calc(18*var(--u)) 0;border-bottom:1px solid rgba(20,17,35,.14);font-size:calc(19*var(--u))}
.gb{height:calc(14*var(--u));border-radius:999px;background:rgba(20,17,35,.08);overflow:hidden}.gb i{display:block;height:100%;border-radius:999px;background:linear-gradient(90deg,var(--indigo),var(--lilac))}
.gr:nth-child(5) .gb i{background:var(--ink)}.gn{text-align:right;font-variant-numeric:tabular-nums}.gu{text-align:right;color:var(--muted);font-variant-numeric:tabular-nums}
.flink{display:inline-flex;align-items:center;gap:calc(14*var(--u));margin-top:calc(40*var(--u));font-size:calc(21*var(--u))}.flink .circ{width:calc(30*var(--u));height:calc(30*var(--u));background:var(--ink)}
.split{display:grid;grid-template-columns:1fr 1fr;gap:calc(64*var(--u));align-items:center}
.facts{list-style:none;margin-top:calc(34*var(--u));display:grid;gap:calc(14*var(--u))}
.facts li{display:flex;align-items:center;gap:calc(14*var(--u));font-size:calc(19*var(--u))}.facts .circ{width:calc(28*var(--u));height:calc(28*var(--u));background:var(--lilac);color:var(--frame)}.facts .circ svg{width:60%;height:60%}
.code{background:#191430;border:1px solid var(--outline);border-radius:calc(22*var(--u));overflow:hidden}
.cbar{display:flex;align-items:center;gap:calc(8*var(--u));padding:calc(16*var(--u)) calc(20*var(--u));border-bottom:1px solid rgba(196,193,255,.2)}
.cbar i{width:calc(11*var(--u));height:calc(11*var(--u));border-radius:50%;background:rgba(255,255,255,.18)}.cbar span{margin-left:auto;font-size:calc(14*var(--u));color:var(--soft)}
.code pre{padding:calc(26*var(--u)) calc(28*var(--u));font:calc(16.5*var(--u))/1.6 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:#e6e4f2;white-space:pre;overflow-x:auto}
.code .k{color:var(--lilac)}.code .s{color:var(--butter)}.code .n{color:#9fd7c4}.code .c{color:#7f7b96}
.inst{display:grid;gap:calc(14*var(--u));min-width:0}#terminal .split{grid-template-columns:.85fr 1.15fr}#terminal .split>div{min-width:0}
.irow{display:grid;grid-template-columns:calc(120*var(--u)) 1fr auto;align-items:center;gap:calc(16*var(--u));background:var(--frame);color:#fff;border-radius:calc(18*var(--u));padding:calc(16*var(--u)) calc(16*var(--u)) calc(16*var(--u)) calc(24*var(--u))}
.irow .os{font-size:calc(15*var(--u));color:var(--soft)}.irow code{font:calc(16*var(--u)) ui-monospace,Menlo,Consolas,monospace;overflow-x:auto;white-space:nowrap}
.cp{height:calc(38*var(--u));padding:0 calc(18*var(--u));border-radius:999px;background:var(--lilac);color:var(--ink);font-size:calc(15*var(--u))}
.dl{display:flex;gap:calc(12*var(--u));flex-wrap:wrap;margin-top:calc(6*var(--u))}
.dl a{display:flex;flex-direction:column;gap:calc(2*var(--u));border:1px solid rgba(20,17,35,.45);border-radius:calc(16*var(--u));padding:calc(14*var(--u)) calc(20*var(--u));font-size:calc(17*var(--u));transition:background-color .25s}.dl a:hover{background:rgba(20,17,35,.07)}.dl small{font-size:calc(13*var(--u));color:#5e5843}
.end{text-align:center;padding-bottom:calc(64*var(--u))}.eyebrow{font-size:calc(17*var(--u));color:var(--soft);letter-spacing:.02em}
.big{font-size:17.2vw;font-weight:600;line-height:.9;letter-spacing:-.06em;margin:calc(20*var(--u)) 0 calc(36*var(--u));background:linear-gradient(180deg,#fff 20%,#6e6a86);-webkit-background-clip:text;background-clip:text;color:transparent;white-space:nowrap}
.ctas{display:flex;justify-content:center;gap:calc(16*var(--u))}.ctas .pl{height:calc(52*var(--u));font-size:calc(18*var(--u))}.ctas .pl.cta .circ{width:calc(27*var(--u));height:calc(27*var(--u))}.pl.ghost{border:1px solid rgba(255,255,255,.4)}
.g2x{display:grid;grid-template-columns:1fr 1fr;gap:calc(20*var(--u));margin-top:calc(50*var(--u))}.g3x{display:grid;grid-template-columns:repeat(3,1fr);gap:calc(24*var(--u));margin-top:calc(50*var(--u))}
.ac{border:1px solid rgba(20,17,35,.2);border-radius:calc(22*var(--u));padding:calc(30*var(--u)) calc(32*var(--u));background:rgba(255,255,255,.35)}.ac.dk{border-color:var(--outline);background:transparent}
.ac h3,.uc h3{font-size:calc(28*var(--u));font-weight:500;letter-spacing:-.03em;margin:calc(22*var(--u)) 0 calc(10*var(--u))}.ac p{font-size:calc(17*var(--u));line-height:calc(25*var(--u));color:var(--muted)}.ac.dk p,.uc p{color:var(--soft)}
.tg{display:inline-flex;align-items:center;height:calc(30*var(--u));padding:0 calc(13*var(--u));border-radius:999px;font-size:calc(14*var(--u));border:1px solid currentColor;color:#5b56c2}.dark .tg{color:var(--lilac)}
.tg.ok{color:#1f7a55}.dark .tg.ok{color:#7fd9b0}.tg.warn{color:#8a6a00}.dark .tg.warn{color:var(--butter)}.tg.err{color:#b4373b}.dark .tg.err{color:#ff9a9a}
.uc{border-top:1px solid var(--outline);padding-top:calc(22*var(--u))}.uc .sn{font-size:calc(22*var(--u))}.uc p{font-size:calc(17*var(--u));line-height:calc(25*var(--u))}
.calc{display:grid;grid-template-columns:1.4fr 1fr 1fr 1fr;gap:calc(24*var(--u));align-items:end;margin-top:calc(34*var(--u));background:var(--frame);color:#fff;border-radius:calc(22*var(--u));padding:calc(26*var(--u)) calc(30*var(--u))}
.calc label{display:block;font-size:calc(14*var(--u));color:var(--soft);margin-bottom:calc(8*var(--u))}.calc input{width:100%;height:calc(48*var(--u));border-radius:999px;border:1px solid var(--outline);background:transparent;color:#fff;font:inherit;font-size:calc(18*var(--u));padding:0 calc(20*var(--u))}
.calc b{display:block;font-size:calc(34*var(--u));font-weight:500;letter-spacing:-.03em;color:var(--butter)}.calc span{font-size:calc(14*var(--u));color:var(--soft)}
.tb,.prov{margin-top:calc(30*var(--u));border-top:1px solid var(--outline)}.tb>div,.prov>div{display:grid;grid-template-columns:1.4fr 1fr 1.2fr;gap:calc(20*var(--u));padding:calc(16*var(--u)) 0;border-bottom:1px solid var(--outline);font-size:calc(17*var(--u))}
.tb .th,.prov .th{font-size:calc(14*var(--u));color:var(--soft)}
.prov{margin-top:0;border-top:0;background:var(--frame);color:#fff;border-radius:calc(18*var(--u));padding:calc(6*var(--u)) calc(22*var(--u))}.prov>div{font-size:calc(15*var(--u));padding:calc(10*var(--u)) 0}.prov>div:last-child{border-bottom:0}.prov code{font:calc(13.5*var(--u)) ui-monospace,Menlo,Consolas,monospace;color:var(--butter)}
.plans{display:grid;grid-template-columns:repeat(3,1fr);gap:calc(22*var(--u));margin-top:calc(50*var(--u))}
.plan{display:flex;flex-direction:column;border:1px solid rgba(20,17,35,.2);border-radius:calc(26*var(--u));padding:calc(30*var(--u));background:rgba(255,255,255,.4)}
.plan.hl{background:var(--frame);color:#fff;border-color:var(--frame)}.plan.hl .tg{color:var(--lilac)}
.pt{display:flex;justify-content:space-between;align-items:center}.pt h3{font-size:calc(30*var(--u));font-weight:500;letter-spacing:-.03em}
.price{font-size:calc(64*var(--u));letter-spacing:-.05em;margin-top:calc(22*var(--u));line-height:1}.price small{font-size:calc(17*var(--u));letter-spacing:0;color:var(--muted);margin-left:calc(8*var(--u))}.plan.hl .price small{color:var(--soft)}
.pd{margin-top:calc(12*var(--u));font-size:calc(16.5*var(--u));color:var(--muted)}.plan.hl .pd{color:var(--soft)}
.plan ul{list-style:none;display:grid;gap:calc(12*var(--u));margin:calc(24*var(--u)) 0 calc(30*var(--u));flex:1}.plan li{display:flex;gap:calc(12*var(--u));font-size:calc(16*var(--u));line-height:calc(22*var(--u))}
.plan li .circ{width:calc(22*var(--u));height:calc(22*var(--u));background:var(--ink);color:#fff;margin-top:calc(1*var(--u))}.plan.hl li .circ{background:var(--lilac);color:var(--frame)}.plan li .circ svg{width:62%;height:62%}
.pbtn{display:flex;justify-content:center;align-items:center;height:calc(50*var(--u));border-radius:999px;background:var(--ink);color:#fff;font-size:calc(17*var(--u))}.pbtn.off{background:transparent;color:inherit;border:1px solid currentColor;opacity:.55}
.pnote{margin-top:calc(26*var(--u));font-size:calc(15*var(--u));color:var(--muted)}.pnote a{text-decoration:underline}
.notes{display:grid;gap:calc(22*var(--u));margin-top:calc(34*var(--u))}.notes h3{font-size:calc(21*var(--u));font-weight:500;letter-spacing:-.02em}.notes p{font-size:calc(16*var(--u));line-height:calc(23*var(--u));color:#4a4636;margin-top:calc(6*var(--u))}
.notes code{font:calc(14*var(--u)) ui-monospace,Menlo,Consolas,monospace}.small2{font-size:calc(13.5*var(--u));color:#5e5843}
#terminal .split{align-items:start}
.faq{margin-top:calc(40*var(--u));border-top:1px solid var(--outline)}.faq details{border-bottom:1px solid var(--outline)}
.faq summary{list-style:none;cursor:pointer;display:flex;justify-content:space-between;align-items:center;gap:calc(20*var(--u));padding:calc(24*var(--u)) 0;font-size:calc(24*var(--u));letter-spacing:-.02em}.faq summary::-webkit-details-marker{display:none}
.pm{width:calc(34*var(--u));height:calc(34*var(--u));border-radius:50%;border:1px solid var(--outline);position:relative;flex:none;transition:transform .35s,background-color .35s}
.pm::before,.pm::after{content:"";position:absolute;left:50%;top:50%;width:40%;height:1.5px;background:#fff;transform:translate(-50%,-50%)}.pm::after{transform:translate(-50%,-50%) rotate(90deg)}
details[open] .pm{transform:rotate(45deg);background:var(--lilac);border-color:var(--lilac)}details[open] .pm::before,details[open] .pm::after{background:var(--frame)}
.faq p{padding:0 0 calc(26*var(--u));max-width:calc(820*var(--u));font-size:calc(18*var(--u));line-height:calc(27*var(--u));color:var(--soft)}
@media (max-width:820px){.g2x,.g3x,.plans,.calc{grid-template-columns:1fr;gap:calc(14*var(--u));margin-top:calc(26*var(--u))}.ac{padding:calc(20*var(--u))}.ac h3,.uc h3{font-size:calc(21*var(--u));margin-top:calc(14*var(--u))}.ac p,.uc p{font-size:calc(15*var(--u));line-height:calc(21*var(--u))}
  .tg{height:calc(26*var(--u));font-size:calc(12.5*var(--u))}.calc{padding:calc(18*var(--u))}.calc b{font-size:calc(26*var(--u))}.calc span,.calc label{font-size:calc(12.5*var(--u))}.calc input{height:calc(42*var(--u));font-size:calc(16*var(--u))}
  .tb>div{grid-template-columns:1fr;gap:calc(2*var(--u));font-size:calc(14.5*var(--u))}.tb .th{display:none}.prov>div{grid-template-columns:1fr 1fr;font-size:calc(13*var(--u))}.prov>div code{display:none}.prov .th span:nth-child(2){display:none}
  .plan{padding:calc(22*var(--u))}.pt h3{font-size:calc(24*var(--u))}.price{font-size:calc(46*var(--u))}.price small,.pd,.plan li{font-size:calc(14.5*var(--u))}.pbtn{height:calc(44*var(--u));font-size:calc(15*var(--u))}.pnote{font-size:calc(13*var(--u))}
  .notes h3{font-size:calc(18*var(--u))}.notes p{font-size:calc(14.5*var(--u));line-height:calc(20*var(--u))}.faq summary{font-size:calc(17*var(--u));padding:calc(16*var(--u)) 0}.pm{width:calc(28*var(--u));height:calc(28*var(--u))}.faq p{font-size:calc(14.5*var(--u));line-height:calc(21*var(--u))}}
html.anim .fp:not(.in) .fh h2{visibility:hidden}html.anim .fp:not(.in) .pp{opacity:0}html.anim .ri:not(.in){visibility:hidden}
@media (max-width:820px){
  .fp{margin:calc(8*var(--u)) calc(6*var(--u)) 0;border-radius:calc(24*var(--u));padding:calc(46*var(--u)) calc(20*var(--u)) calc(48*var(--u))}
  .fh h2{font-size:calc(40*var(--u));line-height:calc(46*var(--u))}.fp .pp{font-size:calc(16*var(--u));line-height:calc(22*var(--u))}
  .steps,.split{grid-template-columns:1fr;gap:calc(26*var(--u))}.steps{margin-top:calc(30*var(--u))}.step h3{font-size:calc(22*var(--u));margin-top:calc(12*var(--u))}.step p{font-size:calc(15*var(--u));line-height:calc(21*var(--u))}.sn{font-size:calc(34*var(--u))}
  .gas{margin-top:calc(28*var(--u))}.gr{grid-template-columns:1fr auto;gap:calc(6*var(--u)) calc(12*var(--u));font-size:calc(14.5*var(--u))}.gb{grid-column:1/-1;order:3}.gu{display:none}
  .facts li{font-size:calc(15.5*var(--u))}.facts .circ{width:calc(24*var(--u));height:calc(24*var(--u))}
  .code pre{font-size:calc(12*var(--u));padding:calc(18*var(--u))}.irow{grid-template-columns:1fr auto;padding:calc(12*var(--u)) calc(12*var(--u)) calc(12*var(--u)) calc(16*var(--u))}.irow .os{grid-column:1/-1;font-size:calc(12.5*var(--u))}.irow code{font-size:calc(12.5*var(--u))}.cp{height:calc(32*var(--u));font-size:calc(13*var(--u))}
  .dl a{font-size:calc(14*var(--u))}.eyebrow{font-size:calc(13*var(--u))}.ctas .pl{height:calc(44*var(--u));font-size:calc(15*var(--u))}.flink{font-size:calc(16*var(--u))}}
</style></head><body>
<header class="frame" id="top"><div class="stage">
  <div class="media" aria-hidden="true"><video id="hv" muted playsinline preload="auto" loop poster="/media/hero-poster.webp" src="/media/hero.mp4"></video></div>
  <div class="head"><h1 aria-label="Quantum-safe for every vault."><span aria-hidden="true">Quantum-safe</span><span class="l2" aria-hidden="true">${layers}<span>for every vault.</span></span></h1>
    <a class="crow" href="#terminal"><span class="circ">${arrow("#fff")}</span>Get the wallet<span class="sr"></span></a><div class="full"></div>
    <p class="hp">${NAME} keeps your vault behind an ML-DSA-65 key made on your own computer. The contract checks every signature itself, so a quantum computer can't fake your approval.</p>
    <button class="hca${B.ca ? "" : " soon"}" ${B.ca ? `data-copy="${B.ca}" title="Copy contract address"` : "disabled"}><span class="k">CA</span><span class="v">${B.ca ? B.ca : `${B.ticker || "$KAEON"} launching on Pons`}</span>${B.ca ? `<span class="c">Copy</span>` : ""}</button></div>
</div>
  <div class="tab t-logo"></div><div class="tab t-right"></div>
  ${[1, 2, 3, 4].map((i) => `<i class="fil f${i}" aria-hidden="true"></i>`).join("")}
  <a class="logo" href="#top"><span class="mark">${keyhole}</span>${UP}</a>
  <nav class="navpill" aria-label="Main"><a href="#how">How it works</a><a href="/try">Try it</a><a href="/docs">Guide</a><a href="#pricing">Pricing</a><a href="#faq">FAQ</a><a href="/tokenomics">Tokenomics</a>${B.github ? `<a href="${B.github}" rel="noopener">GitHub</a>` : ""}${B.x ? `<a href="${B.x}" rel="noopener">X</a>` : ""}</nav>
  <div class="tr"><a class="pl lang" href="/docs#network">Robinhood<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 3.5l3 3 3-3" fill="none" stroke="#fff" stroke-width="1.4"/></svg></a>
    <a class="pl cta" href="/wallet"><span class="circ">${arrow("#141123")}</span>Open Wallet</a></div>
</header>
<section class="panel" id="partners"><div class="ph"><h2>Built on standards</h2></div><div class="hair"></div>
  <p class="pp">${NAME} runs on public, reviewed cryptography and open Ethereum standards. Nothing proprietary sits between your key and the chain.</p>
  <a class="plink" href="#terminal" id="contact"><span class="circ">${arrow("#141123")}</span>Get the wallet</a>
  <div class="mq" aria-label="Standards"><div class="track" id="track">${STD.map(([t, s]) => `<div class="lc"><svg viewBox="0 0 44 44" aria-hidden="true">${s}</svg><b>${t}</b></div>`).join("")}</div></div></section>
<section class="panel" id="services"><div class="ph"><h2>How can ${NAME} help?</h2></div><div class="hair"></div>
  <p class="pp">From the key on your desk to the agent that pays for your APIs, every step is signed with a post-quantum key and checked by the contract.</p>
  <a class="plink" href="/docs"><span class="circ">${arrow("#141123")}</span>Guide</a>
  <div class="cards">${CARDS.map(([n, t, d, href, x], i) => `<article class="card" tabindex="0">
    <div class="face base"><span class="num">${n}</span><h3>${t}</h3><p class="desc" style="top:83cqw;color:var(--soft)">${d}</p><a class="lm" href="${href}" tabindex="-1"><span class="circ">${arrow("#100c20")}</span>Learn more</a></div>
    <div class="face fill" aria-hidden="true"><span class="num">${n}</span><h3>${t}</h3><p class="desc" style="top:83cqw">${d}</p><a class="lm" href="${href}" tabindex="-1"><span class="circ">${arrow("#f8ec9e")}</span>Learn more</a></div>
    <canvas class="icon" data-x="${x}" style="background-position:${POSX[i]}% 49.85%" aria-hidden="true"></canvas></article>`).join("")}</div></section>
<section class="fp dark" id="how"><div class="fh"><h2>From signature to settlement</h2></div><div class="fhair"></div>
  <p class="pp">No step relies on an ECDSA key. The relayer pays the gas and has no other power.</p>
  <div class="steps">${STEPS.map(([t, d], i) => `<div class="step ri"><span class="sn">0${i + 1}</span><h3>${t}</h3><p>${d}</p></div>`).join("")}</div></section>
<section class="fp light" id="keys"><div class="fh"><h2>One vault, four kinds of access</h2></div><div class="fhair"></div>
  <p class="pp">Only the post-quantum key can move funds or change settings. Everything else is capped or has no power at all.</p>
  <div class="g2x">${KEYS.map(([tag, k, t, d]) => `<div class="ac ri"><span class="tg ${k}">${tag}</span><h3>${t}</h3><p>${d}</p></div>`).join("")}</div></section>
<section class="fp dark" id="uses"><div class="fh"><h2>Where a post-quantum key pays off</h2></div><div class="fhair"></div>
  <div class="g3x">${USES.map(([t, d], i) => `<div class="uc ri"><span class="sn">/0${i + 1}</span><h3>${t}</h3><p>${d}</p></div>`).join("")}</div></section>
<section class="fp light" id="costs"><div class="fh"><h2>Costs, measured</h2></div><div class="fhair"></div>
  <p class="pp">Gas from our own tests, whole transaction, with signatures made by @noble/post-quantum. Priced at <span id="gp">${PRICE.gwei} gwei</span> and $${fmt(PRICE.ethUsd)} per ETH.</p>
  <div class="gas">${GAS.map((x) => `<div class="gr ri"><span class="gl">${x.label}</span><span class="gb"><i style="width:${Math.max(1.2, (x.gas / maxGas) * 100).toFixed(1)}%"></i></span><span class="gn">${fmt(x.gas)}</span><span class="gu" data-gas="${x.gas}">${usd(x.gas)}</span></div>`).join("")}</div>
  <div class="calc ri"><div><label for="calcEth">ETH in your gas account</label><input id="calcEth" value="0.01" inputmode="decimal"></div>
    <div><b id="cSend">–</b><span>owner actions</span></div><div><b id="cRot">–</b><span>key rotations</span></div><div><b id="cAg">–</b><span>agent payments</span></div></div>
  <a class="flink" href="/benchmark"><span class="circ">${arrow("#fff")}</span>Full benchmark</a></section>
<section class="fp dark" id="limits"><div class="fh"><h2>What ${NAME} doesn't protect</h2></div><div class="fhair"></div>
  <p class="pp">Worth knowing before you move anything you can't afford to lose.</p>
  <div class="g2x">${LIMITS.map(([tag, k, t, d]) => `<div class="ac dk ri"><span class="tg ${k}">${tag}</span><h3>${t}</h3><p>${d}</p></div>`).join("")}</div>
  <div class="tb ri"><div class="th"><span>What</span><span>Network</span><span>Status</span></div>
    <div><span>Wallet, vault and ML-DSA-65 verifier</span><span>Testnet · chain 46630</span><span>Live, with free test ETH</span></div>
    <div><span>Vault on mainnet</span><span>Mainnet · chain 4663</span><span>Beta: at most 0.05 ETH per vault${PROOF ? ` · <a href="/docs#proof" style="color:inherit;text-decoration:underline">verified, see proof</a>` : ""}</span></div>
    <div><span>Cost figures</span><span>Mainnet · chain 4663</span><span>Reads the live gas price</span></div></div></section>
<section class="fp light" id="pricing"><div class="fh"><h2>The wallet and the vault are free</h2></div><div class="fhair"></div>
  <p class="pp">Pro and Team add services we run for you. You pay from your vault in USDG: one approval, then it renews every 30 days until you cancel.</p>
  <div class="plans">${PLANS.map(([n, pr, per, tag, k, d, items, btn], i) => `<div class="plan ${i === 1 ? "hl" : ""} ri"><div class="pt"><h3>${n}</h3><span class="tg ${k}">${tag}</span></div>
    <p class="price">${pr}<small>${per}</small></p><p class="pd">${d}</p><ul>${items.map((x) => `<li><span class="circ">${tick}</span>${x}</li>`).join("")}</ul>
    ${btn ? `<a class="pbtn" href="${btn[1]}">${btn[0]}</a>` : `<span class="pbtn off">Coming soon</span>`}</div>`).join("")}</div>
  <p class="pnote">Payments go straight from your vault to our treasury through an open contract. See the <a href="/refunds">refund policy</a>: cancel any time, full refund within 14 days.</p></section>
<section class="fp dark" id="agents"><div class="split"><div><div class="fh"><h2>Agents on<br>an allowance</h2></div><div class="fhair"></div>
  <p class="pp">Give an AI agent its own ECDSA key and a daily budget in one token. It pays x402 APIs from the vault, and the contract stops it at the limit.</p>
  <ul class="facts">${FACTS.map((f) => `<li class="ri"><span class="circ">${tick}</span>${f}</li>`).join("")}</ul></div>
  <div class="code ri"><div class="cbar"><i></i><i></i><i></i><span>agent.mjs</span></div><pre><span class="k">import</span> { payingFetch } <span class="k">from</span> <span class="s">"./signer/payingFetch.mjs"</span>;

<span class="k">const</span> pay = payingFetch({
  wallet: agentKey, vault, asset: USDG,
  network: <span class="s">"eip155:4663"</span>,
  maxPerPayment: <span class="n">10_000n</span>,
  payTo: [seller],
});

<span class="c">// 402 → pays from the allowance → 200</span>
<span class="k">const</span> res = <span class="k">await</span> pay(<span class="s">"https://api.example/tool"</span>);</pre></div></div></section>
<section class="fp butter" id="terminal"><div class="split"><div><div class="fh"><h2>An agent in<br>your terminal</h2></div><div class="fhair"></div>
  <p class="pp">Type <b>${B.cli || "kaeon"}</b> in a project folder and ask for what you want built or fixed. It edits files and runs commands in that folder only, with the model and key you choose.</p>
  <div class="notes"><div class="ri"><h3>You approve every change</h3><p>Every command asks first. File changes show a diff and ask, unless you turn on <code>/auto on</code>.</p></div>
    <div class="ri"><h3>Start free, or bring your key</h3><p>Without a key, Anthropic and NVIDIA run on our shared key: 20 requests per person and 200 for everyone a day.</p></div></div></div>
  <div class="inst"><div class="prov ri"><div class="th"><span>Provider</span><span>Your key</span><span>Without one</span></div>${PROV.map(([a, k, w]) => `<div><span>${a}</span><code>${k}</code><span>${w}</span></div>`).join("")}</div>
    <div class="irow ri"><span class="os">macOS, Linux</span><code data-o>curl -fsSL ORIGIN/install.sh | sh</code><button class="cp" type="button">Copy</button></div>
    <div class="irow ri"><span class="os">Windows</span><code data-o>irm ORIGIN/install.ps1 | iex</code><button class="cp" type="button">Copy</button></div>
    ${wallets.length ? `<div class="dl ri">${wallets.map((f) => `<a href="/release/${f.name}" title="SHA-256 ${f.sha256}">${f.system} wallet<small>${f.sizeHuman}</small></a>`).join("")}${agentFiles.map((f) => `<a href="/release/${f.name}" title="SHA-256 ${f.sha256}">${f.system} agent<small>${f.sizeHuman}</small></a>`).join("")}</div>` : ""}
    <p class="small2">Both installers check every file against SHA256SUMS and install nothing if one doesn't match. No admin rights needed.</p></div></div></section>
<section class="fp dark" id="faq"><div class="fh"><h2>Before you install</h2></div><div class="fhair"></div>
  <div class="faq">${FAQ.map(([q, a]) => `<details class="ri"><summary>${q}<span class="pm" aria-hidden="true"></span></summary><p>${a}</p></details>`).join("")}</div></section>
<section class="fp dark end" id="start"><p class="eyebrow">Post-quantum vault on Robinhood Chain</p><div class="big" aria-hidden="true">${UP}</div>
  <div class="ctas"><a class="pl cta" href="/wallet"><span class="circ">${arrow("#141123")}</span>Open Wallet</a><a class="pl ghost" href="#terminal">Download</a></div></section>
<footer><span>© 2026 ${NAME} · Robinhood Chain</span><nav><a href="/#pricing">Pricing</a><a href="/docs">Guide</a><a href="/try">Playground</a><a href="/benchmark">Benchmark</a><a href="/tokenomics">Tokenomics</a><a href="/privacy">Privacy</a><a href="/refunds">Refunds</a><a href="/terms">Terms</a></nav></footer>
<video class="feed" id="iv" muted playsinline preload="auto" loop crossorigin="anonymous" src="/media/icons.mp4" aria-hidden="true"></video>
<script>${LENIS}</script>
<script>
(() => {
const root = document.documentElement, RM = matchMedia("(prefers-reduced-motion: reduce)").matches, small = () => root.clientWidth <= 820;
const setU = () => { const w = root.clientWidth; root.style.setProperty("--u", (w > 820 ? w / 1600 : Math.min(w / 390, 1.5)) + "px"); }; setU(); addEventListener("resize", setU);
const U = () => parseFloat(getComputedStyle(root).getPropertyValue("--u"));
if (!RM) root.classList.add("anim");
document.querySelectorAll("[data-copy]").forEach((b) => b.addEventListener("click", () => { navigator.clipboard.writeText(b.dataset.copy).then(() => { const c = b.querySelector(".c"); if (c) { c.textContent = "Copied"; setTimeout(() => (c.textContent = "Copy"), 1400); } }).catch(() => {}); }));
// lenis
let lenis = null; if (!RM && window.Lenis) lenis = new Lenis({ lerp: .067, wheelMultiplier: 1, smoothWheel: true });
document.querySelectorAll('a[href^="#"]').forEach((a) => a.addEventListener("click", (e) => { const id = a.getAttribute("href"); const t = id === "#top" ? 0 : document.querySelector(id); if (t === null) return; e.preventDefault();
  if (lenis) lenis.scrollTo(t, { offset: -10 }); else scrollTo({ top: t === 0 ? 0 : t.getBoundingClientRect().top + scrollY - 10, behavior: RM ? "auto" : "smooth" }); }));
// hero video
const hv = document.getElementById("hv"); if (RM) { hv.currentTime = 0; } else { hv.play().catch(() => {}); }
// marquee: clones + constant speed
const track = document.getElementById("track"), base = [...track.children];
for (let k = 0; k < 3; k++) base.forEach((c) => { const n = c.cloneNode(true); n.setAttribute("aria-hidden", "true"); track.appendChild(n); });
let mx = 0; const setW = () => { const gap = parseFloat(getComputedStyle(track).columnGap) || 0; return base.reduce((s, c) => s + c.getBoundingClientRect().width + gap, 0); };
// entrances: measured curves turned into WAAPI keyframes
const curve = (steps) => { let s = 0; const tot = steps.reduce((a, b) => a + b, 0); return [0, ...steps.map((x) => (s += x) / tot)]; };
const SLIDE = curve([13, 63, 69, 66, 57, 47, 40, 32, 26, 22, 17, 13, 10, 7, 5, 3, 1]), RISE = curve([87, 71, 61, 51, 42, 34, 28, 21, 17, 13, 9, 6, 5, 2, 1]);
function slide(ph) { if (ph.classList.contains("in")) return; ph.classList.add("in"); const h = ph.querySelector("h2"), d = 491 * U();
  h.animate(SLIDE.map((k) => ({ transform: "translateX(" + (-d * (1 - k)) + "px)" })), { duration: 530, fill: "backwards" });
  const panel = ph.closest(".panel"); panel.querySelector(".pp").animate([{ opacity: 0 }, { opacity: 1 }], { duration: 650, delay: 330, fill: "both" });
  panel.querySelector(".plink").animate([{ opacity: 0 }, { opacity: 1 }], { duration: 650, delay: 450, fill: "both" }); }
function rise(card, delay) { if (card.classList.contains("in")) return; card.classList.add("in"); const d = 448 * U() * (small() ? 1.2 : 1);
  card.animate(RISE.map((k) => ({ transform: "translateY(" + d * (1 - k) + "px)" })), { duration: 550, delay, fill: "backwards" }); }
const P = document.getElementById("partners"), S = document.getElementById("services"), cards = [...document.querySelectorAll(".card")];
function triggers() { if (RM) return; const H = innerHeight, sm = small();
  if (P.getBoundingClientRect().top < H * (sm ? .6 : .25)) slide(P.querySelector(".ph"));
  if (!sm) { if (S.getBoundingClientRect().top < H * .25 && !cards[0].classList.contains("in")) { rise(cards[0], 0); setTimeout(() => slide(S.querySelector(".ph")), 270); rise(cards[1], 333); rise(cards[2], 667); } }
  else { if (S.getBoundingClientRect().top < H * .6) slide(S.querySelector(".ph")); cards.forEach((c) => { if (c.getBoundingClientRect().top < H * .92) rise(c, 0); }); } }
// flow panels: title slide, paragraph fade, children rise in a stagger
const FPS = [...document.querySelectorAll(".fp")];
function flow() { if (RM) return; const H = innerHeight, sm = small();
  for (const f of FPS) { if (f.classList.contains("in") || f.getBoundingClientRect().top > H * (sm ? .7 : .55)) continue; f.classList.add("in");
    const h = f.querySelector(".fh h2"); if (h) h.animate(SLIDE.map((k) => ({ transform: "translateX(" + (-491 * U() * (1 - k)) + "px)" })), { duration: 530, fill: "backwards" });
    const pp = f.querySelector(".pp"); if (pp) pp.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 650, delay: 330, fill: "both" });
    [...f.querySelectorAll(".ri")].forEach((el, i) => { el.classList.add("in"); el.animate(RISE.map((k) => ({ transform: "translateY(" + 160 * U() * (1 - k) + "px)", opacity: Math.min(1, k * 1.6) })), { duration: 550, delay: 260 + i * 90, fill: "backwards" }); });
    f.querySelectorAll(".gb i").forEach((b, i) => b.animate([{ transform: "scaleX(0)", transformOrigin: "left" }, { transform: "scaleX(1)", transformOrigin: "left" }], { duration: 900, delay: 420 + i * 90, easing: "cubic-bezier(.16,1,.3,1)", fill: "backwards" })); } }
if (RM) FPS.forEach((f) => f.classList.add("in"));
document.querySelectorAll("code[data-o]").forEach((c) => (c.textContent = c.textContent.replace("ORIGIN", location.origin)));
document.querySelectorAll(".cp").forEach((b) => b.addEventListener("click", () => { const t = b.parentElement.querySelector("code").textContent; navigator.clipboard.writeText(t).then(() => { b.textContent = "Copied"; setTimeout(() => (b.textContent = "Copy"), 1600); }); }));
// gas calculator + live mainnet gas price
let gwei = ${PRICE.gwei}; const GG = { send: ${g("send")}, rot: ${g("rotate")}, ag: ${g("agent")} };
function calc() { const eth = parseFloat(document.getElementById("calcEth").value) || 0, w = eth * 1e9 / gwei; const f = (x) => Math.floor(w / x).toLocaleString("en-US");
  document.getElementById("cSend").textContent = f(GG.send); document.getElementById("cRot").textContent = f(GG.rot); document.getElementById("cAg").textContent = f(GG.ag); }
document.getElementById("calcEth").addEventListener("input", calc); calc();
fetch("https://rpc.mainnet.chain.robinhood.com", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_gasPrice", params: [] }) }).then((r) => r.json()).then((j) => { const gp = parseInt(j.result, 16) / 1e9; if (!(gp > 0)) return; gwei = gp;
  document.getElementById("gp").textContent = gp.toFixed(4) + " gwei (live)"; document.querySelectorAll("[data-gas]").forEach((el) => { const v = el.dataset.gas * gp * 1e-9 * ${PRICE.ethUsd}; el.textContent = v < 0.01 ? "$" + v.toFixed(4) : "$" + v.toFixed(2); }); calc(); }).catch(() => {});
// cards on touch + keyboard
const touch = matchMedia("(hover: none)").matches;
cards.forEach((c) => { c.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(c); } });
  if (touch) c.addEventListener("click", (e) => { if (c.classList.contains("on") && e.target.closest("a")) return; e.preventDefault(); toggle(c); }); });
function toggle(c) { const on = !c.classList.contains("on"); cards.forEach((x) => x.classList.remove("on")); c.classList.toggle("on", on); c.querySelectorAll(".fill a").forEach((a) => (a.tabIndex = on ? 0 : -1)); }
// icons: one WebGL context per card, difference-matted from the #100c20 ground
const iv = document.getElementById("iv"); if (!RM) iv.play().catch(() => {});
const VS = "attribute vec2 p;varying vec2 uv;void main(){uv=p*.5+.5;uv.y=1.-uv.y;gl_Position=vec4(p,0.,1.);}";
const FS = "precision mediump float;varying vec2 uv;uniform sampler2D A;uniform vec4 crop;void main(){vec2 t=crop.xy+uv*crop.zw;vec3 c=texture2D(A,t).rgb;vec3 bg=vec3(.059,.045,.118);float a=smoothstep(.03,.15,distance(c,bg));vec3 f=clamp((c-bg*(1.-a))/max(a,.001),0.,1.);gl_FragColor=vec4(f*a,a);}";
const icons = [...document.querySelectorAll("canvas.icon")].map((cv) => { const gl = cv.getContext("webgl", { premultipliedAlpha: true, alpha: true }); if (!gl) return null;
  const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); return o; }; const pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr); gl.useProgram(pr);
  const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW); const loc = gl.getAttribLocation(pr, "p"); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const tx = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tx); [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T].forEach((p) => gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE)); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  const x0 = +cv.dataset.x; gl.uniform4f(gl.getUniformLocation(pr, "crop"), x0 / 1920, 282 / 1080, 520 / 1920, 520 / 1080); return { cv, gl }; }).filter(Boolean);
function drawIcons(force) { if (iv.readyState < 2) return; const H = innerHeight;
  for (const o of icons) { const r = o.cv.getBoundingClientRect(); if (!force && (r.bottom < -50 || r.top > H + 50)) continue; const d = Math.min(devicePixelRatio, 2), w = Math.round(r.width * d);
    if (o.cv.width !== w) { o.cv.width = o.cv.height = w; } const gl = o.gl; gl.viewport(0, 0, w, w);
    try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, iv); } catch { continue; } gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); o.cv.classList.add("live"); } }
if (RM) { iv.addEventListener("loadeddata", () => drawIcons(true)); addEventListener("scroll", () => drawIcons(), { passive: true }); }
// one loop for everything
let last = performance.now(), setWidth = 0;
function loop(now) { const dt = Math.min(.1, (now - last) / 1000); last = now; if (lenis) lenis.raf(now);
  if (!RM) { if (!setWidth) setWidth = setW(); mx += 90 * U() * dt; if (mx > setWidth) mx -= setWidth; track.style.transform = "translate3d(" + (-mx) + "px,0,0)"; drawIcons(); }
  triggers(); flow(); requestAnimationFrame(loop); }
addEventListener("resize", () => (setWidth = 0)); requestAnimationFrame(loop);
})();
</script></body></html>`;
}
