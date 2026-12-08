import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { randomBytes, bytesToHex } from "@noble/hashes/utils.js";
const $ = (id) => document.getElementById(id), te = new TextEncoder();
let key = null, sig = null, signedMsg = null, checkKey = null, flipped = false;
const ms = (t0) => `${(performance.now() - t0).toFixed(1)} ms`;
const bits = $("tBits"); for (let i = 0; i < 264; i++) bits.appendChild(document.createElement("b"));
function showBits(s) { const bs = [...bits.children]; bs.forEach((b, i) => { b.className = (s[i >> 3] >> (7 - (i & 7))) & 1 ? "on" : ""; }); }
$("tKey").onclick = () => { const t0 = performance.now(); key = ml_dsa65.keygen(randomBytes(32)); checkKey = key.publicKey; sig = null;
  $("tKeyOut").innerHTML = `Public key ${key.publicKey.length.toLocaleString("en-US")} bytes, secret key ${key.secretKey.length.toLocaleString("en-US")} bytes. Took ${ms(t0)}.<br><span class="mono" style="word-break:break-all">${bytesToHex(key.publicKey).slice(0, 96)}…</span>`; $("tVerOut").textContent = ""; };
document.querySelectorAll("[data-msg]").forEach((b) => (b.onclick = () => ($("tMsg").value = b.dataset.msg)));
$("tSign").onclick = () => { if (!key) $("tKey").onclick(); const t0 = performance.now(); signedMsg = $("tMsg").value; sig = ml_dsa65.sign(te.encode(signedMsg), key.secretKey); flipped = false; checkKey = key.publicKey;
  $("tSigOut").textContent = `Signature ${sig.length.toLocaleString("en-US")} bytes. Took ${ms(t0)}. The first 33 bytes, one square per bit:`; showBits(sig); $("tVerOut").textContent = ""; };
$("tVerify").onclick = () => { if (!sig) return ($("tVerOut").textContent = "Sign something first.");
  const msg = $("tMsg").value, t0 = performance.now(), ok = ml_dsa65.verify(sig, te.encode(msg), checkKey);
  const why = msg !== signedMsg ? " The message changed after signing." : flipped ? " One bit of the signature was flipped." : checkKey !== key.publicKey ? " That's a different public key." : "";
  $("tVerOut").innerHTML = ok ? `<span style="color:var(--ok)">✓ Valid signature</span> <span class="muted small">(${ms(t0)})</span>` : `<span style="color:var(--err)">✕ Invalid.</span><span class="muted small">${why} (${ms(t0)})</span>`; };
$("tFlip").onclick = () => { if (!sig) return; sig = sig.slice(); const i = Math.floor(Math.random() * 33 * 8); sig[i >> 3] ^= 1 << (7 - (i & 7)); flipped = true; showBits(sig); $("tVerOut").textContent = "One bit flipped. Checking it now should fail."; };
$("tOther").onclick = () => { checkKey = ml_dsa65.keygen(randomBytes(32)).publicKey; $("tVerOut").textContent = "Checking against a different key now. It should fail."; };
