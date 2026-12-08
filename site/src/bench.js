import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { randomBytes } from "@noble/hashes/utils.js";
const $ = (id) => document.getElementById(id);
function time(fn, n) { fn(); const t0 = performance.now(); for (let i = 0; i < n; i++) fn(); return (performance.now() - t0) / n; }
const f = (x) => (x < 1 ? `${(x * 1000).toFixed(0)} µs` : `${x.toFixed(2)} ms`);
$("bRun").onclick = async () => {
  $("bRun").disabled = true; $("bRun").textContent = "Running…"; await new Promise((r) => setTimeout(r, 30));
  const d = randomBytes(32), k = ml_dsa65.keygen(randomBytes(32)), s = ml_dsa65.sign(d, k.secretKey);
  const ek = secp256k1.utils.randomSecretKey(), ep = secp256k1.getPublicKey(ek), es = secp256k1.sign(d, ek, { prehash: false });
  $("b_k_pq").textContent = f(time(() => ml_dsa65.keygen(randomBytes(32)), 20)); $("b_k_ec").textContent = f(time(() => secp256k1.getPublicKey(secp256k1.utils.randomSecretKey()), 50));
  await new Promise((r) => setTimeout(r, 10));
  $("b_s_pq").textContent = f(time(() => ml_dsa65.sign(d, k.secretKey), 20)); $("b_s_ec").textContent = f(time(() => secp256k1.sign(d, ek, { prehash: false }), 50));
  await new Promise((r) => setTimeout(r, 10));
  $("b_v_pq").textContent = f(time(() => ml_dsa65.verify(s, d, k.publicKey), 20)); $("b_v_ec").textContent = f(time(() => secp256k1.verify(es, d, ep, { prehash: false }), 50));
  $("bRun").disabled = false; $("bRun").textContent = "Run again";
};
