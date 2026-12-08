const { expect } = require("chai");
const { ethers } = require("hardhat");

// Random keys, messages and signatures, plus single-bit flips in every part of the signature and key.
// The contract must agree with noble on every input.
describe("ML-DSA-65 fuzz against noble", function () {
  let noble, rb, keys, v;
  before(async () => {
    noble = (await import("@noble/post-quantum/ml-dsa.js")).ml_dsa65; rb = (await import("@noble/hashes/utils.js")).randomBytes;
    keys = await (await ethers.getContractFactory("PQKeyStore")).deploy();
    v = await (await ethers.getContractFactory("PQVerifier")).deploy(await keys.getAddress());
  });
  it("registered keys: 12 keys x 8 signatures, valid and bit-flipped", async () => {
    let checks = 0;
    for (let k = 0; k < 12; k++) {
      const { secretKey, publicKey } = noble.keygen(rb(32)), rho = ethers.hexlify(publicKey.slice(0, 32));
      await (await keys.registerA(rho, 0)).wait(); await (await keys.registerA(rho, 1)).wait(); await (await keys.registerT(publicKey)).wait();
      for (let s = 0; s < 8; s++) {
        const msg = rb(s % 3 === 0 ? 32 : 1 + ((k * 37 + s * 11) % 200)), sig = noble.sign(msg, secretKey);
        expect(await v.verify(publicKey, msg, sig)).to.equal(true); checks++;
        // one flip in c~ (0..47), z (48..3247), hints (3248..3308)
        for (const region of [[0, 48], [48, 3248], [3248, 3309]]) {
          const s2 = sig.slice(), pos = region[0] + Math.floor(Math.random() * (region[1] - region[0]));
          s2[pos] ^= 1 << Math.floor(Math.random() * 8);
          expect(await v.verify(publicKey, msg, s2)).to.equal(noble.verify(s2, msg, publicKey)); checks++;
        }
      }
      // a flipped public key bit (unregistered path for that altered key)
      const p2 = publicKey.slice(); p2[32 + Math.floor(Math.random() * 1920)] ^= 1;
      const msg = rb(32), sig = noble.sign(msg, secretKey);
      expect(await v.verify(p2, msg, sig)).to.equal(false); checks++;
    }
    console.log("      checks:", checks);
  });
  it("hint encodings noble rejects are rejected", async () => {
    const { secretKey, publicKey } = noble.keygen(rb(32)), msg = rb(32);
    let tried = 0;
    for (let t = 0; t < 20; t++) {
      const sig = noble.sign(msg, secretKey), s2 = sig.slice();
      const kind = t % 4;
      if (kind === 0) s2[3248 + 55 + (t % 6)] = 56;                           // row end past omega
      if (kind === 1) { s2[3248 + 55] = s2[3248 + 56] = 0; }                  // ends going backwards (if not already 0)
      if (kind === 2) s2[3248 + 54] ^= 7;                                       // junk in the unused tail
      if (kind === 3 && s2[3248 + 55] >= 2) { const a = s2[3248]; s2[3248] = s2[3249]; s2[3249] = a; } // unsorted indices
      expect(await v.verify(publicKey, msg, s2)).to.equal(noble.verify(s2, msg, publicKey)); tried++;
    }
    console.log("      malformed hint cases:", tried);
  });
});
