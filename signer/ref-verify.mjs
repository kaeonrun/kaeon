// Plain-JS ML-DSA-65 verifier written step by step from FIPS 204 (Algorithms 8, 21, 29, 36, 40, 41, 42).
// It is the reference the Solidity verifier is ported from: same steps, same order, same intermediate values.
import { shake128, shake256 } from "@noble/hashes/sha3.js";

export const Q = 8380417, N = 256, D = 13, K = 6, L = 5, TAU = 49, LAMBDA_BYTES = 48;
export const GAMMA1 = 1 << 19, GAMMA2 = (Q - 1) / 32, BETA = 196, OMEGA = 55;
export const PK_BYTES = 1952, SIG_BYTES = 3309;

const mod = (a) => { const r = a % Q; return r < 0 ? r + Q : r; };
const mulq = (a, b) => Number((BigInt(a) * BigInt(b)) % BigInt(Q));
const powq = (b, e) => { let r = 1n, x = BigInt(b), q = BigInt(Q); for (let E = BigInt(e); E > 0n; E >>= 1n) { if (E & 1n) r = r * x % q; x = x * x % q; } return Number(r); };
const brv8 = (k) => { let r = 0; for (let i = 0; i < 8; i++) r |= ((k >> i) & 1) << (7 - i); return r; };
export const ZETAS = Array.from({ length: 256 }, (_, k) => powq(1753, brv8(k)));
const NINV = 8347681;

export function ntt(w) { w = w.slice(); let m = 0;
  for (let len = 128; len >= 1; len >>= 1) for (let start = 0; start < 256; start += 2 * len) { const z = ZETAS[++m];
    for (let j = start; j < start + len; j++) { const t = mulq(z, w[j + len]); w[j + len] = mod(w[j] - t); w[j] = mod(w[j] + t); } }
  return w; }
export function invntt(w) { w = w.slice(); let m = 256;
  for (let len = 1; len < 256; len <<= 1) for (let start = 0; start < 256; start += 2 * len) { const z = Q - ZETAS[--m];
    for (let j = start; j < start + len; j++) { const t = w[j]; w[j] = mod(t + w[j + len]); w[j + len] = mulq(z, mod(t - w[j + len])); } }
  return w.map((x) => mulq(x, NINV)); }

// Bits are packed little-endian: coefficient i occupies bits [i*b, (i+1)*b).
function unpack(bytes, off, b, count) { const out = new Array(count); let acc = 0, accBits = 0, p = off;
  for (let i = 0; i < count; i++) { while (accBits < b) { acc += bytes[p++] * 2 ** accBits; accBits += 8; }
    out[i] = acc % (2 ** b); acc = Math.floor(acc / 2 ** b); accBits -= b; }
  return out; }

export function rejNttPoly(seed) { // seed = rho || s || r (34 bytes), SHAKE128
  const out = []; let stream = shake128(seed, { dkLen: 168 * 6 }), p = 0;
  while (out.length < 256) { if (p + 3 > stream.length) { stream = shake128(seed, { dkLen: stream.length * 2 }); }
    const v = stream[p] | (stream[p + 1] << 8) | ((stream[p + 2] & 0x7f) << 16); p += 3; if (v < Q) out.push(v); }
  return out; }
export function expandA(rho) { const A = [];
  for (let r = 0; r < K; r++) { const row = []; for (let s = 0; s < L; s++) row.push(rejNttPoly(Uint8Array.from([...rho, s, r]))); A.push(row); }
  return A; }

export function sampleInBall(ct) { const c = new Array(256).fill(0); let stream = shake256(ct, { dkLen: 136 * 2 });
  let p = 8; const sign = stream.slice(0, 8); let bit = 0;
  for (let i = 256 - TAU; i < 256; i++) { let j; do { if (p >= stream.length) stream = shake256(ct, { dkLen: stream.length * 2 }); j = stream[p++]; } while (j > i);
    c[i] = c[j]; c[j] = ((sign[bit >> 3] >> (bit & 7)) & 1) ? Q - 1 : 1; bit++; }
  return c; }

function decompose(r) { const rp = mod(r); let r0 = rp % (2 * GAMMA2); if (r0 > GAMMA2) r0 -= 2 * GAMMA2;
  if (rp - r0 === Q - 1) return [0, r0 - 1]; return [(rp - r0) / (2 * GAMMA2), r0]; }
function useHint(h, r) { const [r1, r0] = decompose(r); if (!h) return r1; return r0 > 0 ? (r1 + 1) % 16 : (r1 + 15) % 16; }

function hintUnpack(y) { const h = Array.from({ length: K }, () => new Array(256).fill(0)); let index = 0;
  for (let i = 0; i < K; i++) { const end = y[OMEGA + i]; if (end < index || end > OMEGA) return null; const first = index;
    while (index < end) { if (index > first && y[index - 1] >= y[index]) return null; h[i][y[index]] = 1; index++; } }
  for (let i = index; i < OMEGA; i++) if (y[i] !== 0) return null;
  return h; }

export function verify(pk, msg, sig, ctx = new Uint8Array(0)) {
  if (pk.length !== PK_BYTES || sig.length !== SIG_BYTES) return false;
  const rho = pk.slice(0, 32), t1 = []; for (let i = 0; i < K; i++) t1.push(unpack(pk, 32 + 320 * i, 10, 256));
  const ct = sig.slice(0, LAMBDA_BYTES), z = [];
  for (let i = 0; i < L; i++) z.push(unpack(sig, LAMBDA_BYTES + 640 * i, 20, 256).map((v) => GAMMA1 - v));
  const h = hintUnpack(sig.slice(LAMBDA_BYTES + 640 * L)); if (!h) return false;
  for (const p of z) for (const v of p) if (Math.abs(v) >= GAMMA1 - BETA) return false;
  const A = expandA(rho), tr = shake256(pk, { dkLen: 64 });
  const mu = shake256(Uint8Array.from([...tr, 0, ctx.length, ...ctx, ...msg]), { dkLen: 64 });
  const cHat = ntt(sampleInBall(ct)), zHat = z.map((p) => ntt(p.map(mod)));
  const w1 = [];
  for (let r = 0; r < K; r++) { const acc = new Array(256).fill(0), tHat = ntt(t1[r].map((v) => v * (1 << D)));
    for (let j = 0; j < 256; j++) { let s = 0; for (let c = 0; c < L; c++) s = mod(s + mulq(A[r][c][j], zHat[c][j])); acc[j] = mod(s - mulq(cHat[j], tHat[j])); }
    const w = invntt(acc); w1.push(w.map((v, j) => useHint(h[r][j], v))); }
  const enc = new Uint8Array(K * 128); for (let r = 0; r < K; r++) for (let j = 0; j < 128; j++) enc[r * 128 + j] = w1[r][2 * j] | (w1[r][2 * j + 1] << 4);
  const ct2 = shake256(Uint8Array.from([...mu, ...enc]), { dkLen: LAMBDA_BYTES });
  return ct2.every((b, i) => b === ct[i]);
}
