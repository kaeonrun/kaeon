const { expect } = require("chai");
const { ethers } = require("hardhat");

let noble, sha3, ref, rb;
before(async () => {
  noble = (await import("@noble/post-quantum/ml-dsa.js")).ml_dsa65;
  sha3 = await import("@noble/hashes/sha3.js");
  ref = await import("../signer/ref-verify.mjs");
  rb = (await import("@noble/hashes/utils.js")).randomBytes;
});
const hex = (u) => ethers.hexlify(u);

describe("MLDSA65 primitives", () => {
  let h;
  before(async () => { h = await (await ethers.getContractFactory("MLDSAHarness")).deploy(); });
  it("SHAKE128 and SHAKE256 match noble across block boundaries", async () => {
    for (const len of [0, 1, 34, 135, 136, 137, 167, 168, 169, 300, 1952]) {
      const inp = rb(len);
      expect(await h.shake(inp, 136, 64)).to.equal(hex(sha3.shake256(inp, { dkLen: 64 })));
      expect(await h.shake(inp, 168, 400)).to.equal(hex(sha3.shake128(inp, { dkLen: 400 })));
    }
  });
  it("NTT matches the reference", async () => {
    const p = Array.from({ length: 256 }, () => Math.floor(Math.random() * ref.Q));
    const out = (await h.ntt(p)).map((x) => Number(x % BigInt(ref.Q)));
    expect(out).to.deep.equal(ref.ntt(p));
  });
});

describe("PQVerifier", () => {
  let keys, v;
  before(async () => {
    keys = await (await ethers.getContractFactory("PQKeyStore")).deploy();
    v = await (await ethers.getContractFactory("PQVerifier")).deploy(await keys.getAddress());
  });
  it("accepts valid signatures and rejects tampered ones (no tables)", async () => {
    for (let t = 0; t < 6; t++) {
      const { secretKey, publicKey } = noble.keygen(rb(32));
      const msg = rb(t === 0 ? 0 : 32 * t), sig = noble.sign(msg, secretKey);
      expect(await v.verifyNoTables(publicKey, msg, sig)).to.equal(true);
      const s2 = sig.slice(); s2[(t * 541) % sig.length] ^= 1 << (t % 8);
      expect(await v.verifyNoTables(publicKey, msg, s2)).to.equal(noble.verify(s2, msg, publicKey));
      const m2 = msg.length ? msg.slice() : Uint8Array.of(1); if (msg.length) m2[0] ^= 1;
      expect(await v.verifyNoTables(publicKey, m2, sig)).to.equal(false);
      const other = noble.keygen(rb(32)).publicKey;
      expect(await v.verifyNoTables(other, msg, sig)).to.equal(false);
    }
  });
  it("registered tables give the same answers", async () => {
    const { secretKey, publicKey } = noble.keygen(rb(32));
    const rho = hex(publicKey.slice(0, 32));
    const g = [];
    g.push((await (await keys.registerA(rho, 0)).wait()).gasUsed);
    g.push((await (await keys.registerA(rho, 1)).wait()).gasUsed);
    g.push((await (await keys.registerT(publicKey)).wait()).gasUsed);
    console.log("      register gas A0/A1/T:", g.map(String).join(" / "));
    expect(await keys.isRegistered(ethers.keccak256(publicKey), rho)).to.equal(true);
    for (let t = 0; t < 4; t++) {
      const msg = rb(32), sig = noble.sign(msg, secretKey);
      expect(await v.verify(publicKey, msg, sig)).to.equal(true);
      const s2 = sig.slice(); s2[100 + t * 700] ^= 4;
      expect(await v.verify(publicKey, msg, s2)).to.equal(noble.verify(s2, msg, publicKey));
    }
    const ptr = await keys.storeKey.staticCall(publicKey); await (await keys.storeKey(publicKey)).wait();
    const msg = rb(32), sig = noble.sign(msg, secretKey);
    expect(await v.verifyStored(ptr, msg, sig)).to.equal(true);
    const fast = await v.verify.estimateGas(publicKey, msg, sig);
    const slow = await v.verifyNoTables.estimateGas(publicKey, msg, sig);
    console.log("      verify gas registered/unregistered:", String(fast), "/", String(slow));
  });
});
