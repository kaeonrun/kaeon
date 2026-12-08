import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { randomBytes } from "@noble/hashes/utils.js";
import { verify } from "./ref-verify.mjs";
let ok = 0, bad = 0;
for (let t = 0; t < 30; t++) {
  const { secretKey, publicKey } = ml_dsa65.keygen(randomBytes(32));
  const msg = randomBytes(32), sig = ml_dsa65.sign(msg, secretKey);
  const n = ml_dsa65.verify(sig, msg, publicKey), r = verify(publicKey, msg, sig);
  if (!n || !r) { console.log("valid mismatch", t, n, r); bad++; continue; }
  const s2 = sig.slice(); s2[(t * 97) % sig.length] ^= 1 << (t % 8);
  const m2 = msg.slice(); m2[t % 32] ^= 1;
  const cases = [[s2, msg], [sig, m2]];
  for (const [s, m] of cases) { const a = ml_dsa65.verify(s, m, publicKey), b = verify(publicKey, m, s); if (a !== b) { console.log("tamper mismatch", t, a, b); bad++; } }
  ok++;
}
console.log("ok", ok, "bad", bad);
