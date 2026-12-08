const { ethers } = require("hardhat");
it("stages", async () => {
  const noble = (await import("@noble/post-quantum/ml-dsa.js")).ml_dsa65, rb = (await import("@noble/hashes/utils.js")).randomBytes;
  const h = await (await ethers.getContractFactory("MLDSAHarness")).deploy();
  const { secretKey, publicKey } = noble.keygen(rb(32)); const msg = rb(32), sig = noble.sign(msg, secretKey);
  for (let u = 0; u <= 5; u++) { try { console.log("stage", u, String(await h.stage(publicKey, msg, sig, u, { gasLimit: 30_000_000 }))); } catch (e) { console.log("stage", u, "FAIL", e.message.slice(0, 80)); } }
});
