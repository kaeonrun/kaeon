const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");

let pv, rb;
before(async () => { pv = await import("../signer/pqvault.mjs"); rb = (await import("@noble/hashes/utils.js")).randomBytes; });

describe("PQVault", function () {
  let keys, verifier, factory, vault, va, owner, chainId, relayer, alice, agent;
  const reg = async (pk) => { const rho = ethers.hexlify(pk.slice(0, 32)); await (await keys.registerA(rho, 0)).wait(); await (await keys.registerA(rho, 1)).wait(); await (await keys.registerT(pk)).wait(); };
  const sendSigned = async ({ to, value = 0n, data = "0x", callGas = 300000n, deadline, key = owner, nonce, from = relayer, gasLimit = 25_000_000 }) => {
    nonce = nonce ?? await vault.nonce();
    deadline = deadline ?? BigInt(await time.latest()) + 1800n;
    const sig = pv.signExecute({ chainId, vault: va, to, value, data, callGas, nonce, deadline }, key.secretKey);
    return vault.connect(from).execute(to, value, data, callGas, deadline, sig, { gasLimit });
  };

  before(async () => {
    [relayer, alice, agent] = await ethers.getSigners();
    chainId = (await ethers.provider.getNetwork()).chainId;
    keys = await (await ethers.getContractFactory("PQKeyStore")).deploy();
    verifier = await (await ethers.getContractFactory("PQVerifier")).deploy(await keys.getAddress());
    factory = await (await ethers.getContractFactory("PQVaultFactory")).deploy(await verifier.getAddress());
    owner = pv.keyFromSeed(rb(32));
    const salt = ethers.ZeroHash;
    va = (await factory.create.staticCall(owner.publicKey, salt));
    const rc = await (await factory.create(owner.publicKey, salt)).wait();
    console.log("      create vault gas:", String(rc.gasUsed));
    vault = await ethers.getContractAt("PQVault", va);
    await relayer.sendTransaction({ to: va, value: ethers.parseEther("1") });
  });

  it("stores the owner key and its hash", async () => {
    expect(await vault.keyHash()).to.equal(ethers.keccak256(owner.publicKey));
    expect(await keys.loadKey(await vault.keyPointer())).to.equal(ethers.hexlify(owner.publicKey));
  });

  it("client digest matches the contract", async () => {
    const d = { to: alice.address, value: 5n, data: "0x1234", callGas: 1000n, nonce: 7n, deadline: 99n };
    expect(pv.executeDigest({ chainId, vault: va, ...d })).to.equal(await vault.executeDigest(d.to, d.value, d.data, d.callGas, d.nonce, d.deadline));
  });

  it("sends ETH on a valid signature (unregistered key), any relayer pays", async () => {
    const before = await ethers.provider.getBalance(alice.address);
    const rc = await (await sendSigned({ to: alice.address, value: ethers.parseEther("0.001"), callGas: 50000n })).wait();
    console.log("      signed transfer gas, key not registered:", String(rc.gasUsed));
    expect(await ethers.provider.getBalance(alice.address) - before).to.equal(ethers.parseEther("0.001"));
    expect(await vault.nonce()).to.equal(1n);
  });

  it("is cheaper once the key is registered", async () => {
    await reg(owner.publicKey);
    const rc = await (await sendSigned({ to: alice.address, value: 1n, callGas: 50000n })).wait();
    console.log("      signed transfer gas, key registered:", String(rc.gasUsed));
    expect(rc.gasUsed).to.be.lessThan(5_000_000n);
  });

  it("rejects replay, tampering, expiry, another key and a relayer edit", async () => {
    const n = await vault.nonce(), deadline = BigInt(await time.latest()) + 1800n;
    const action = { chainId, vault: va, to: alice.address, value: 10n, data: "0x", callGas: 50000n, nonce: n, deadline };
    const sig = pv.signExecute(action, owner.secretKey);
    await (await vault.execute(alice.address, 10n, "0x", 50000n, deadline, sig, { gasLimit: 25e6 })).wait();
    await expect(vault.execute(alice.address, 10n, "0x", 50000n, deadline, sig, { gasLimit: 25e6 })).to.be.revertedWithCustomError(vault, "BadSignature");
    const s2 = ethers.getBytes(pv.signExecute({ ...action, nonce: n + 1n }, owner.secretKey)); s2[777] ^= 2;
    await expect(vault.execute(alice.address, 10n, "0x", 50000n, deadline, s2, { gasLimit: 25e6 })).to.be.revertedWithCustomError(vault, "BadSignature");
    const good = pv.signExecute({ ...action, nonce: n + 1n }, owner.secretKey);
    await expect(vault.execute(alice.address, 11n, "0x", 50000n, deadline, good, { gasLimit: 25e6 })).to.be.revertedWithCustomError(vault, "BadSignature");
    await expect(vault.execute(relayer.address, 10n, "0x", 50000n, deadline, good, { gasLimit: 25e6 })).to.be.revertedWithCustomError(vault, "BadSignature");
    await expect(vault.execute(alice.address, 10n, "0x", 60000n, deadline, good, { gasLimit: 25e6 })).to.be.revertedWithCustomError(vault, "BadSignature");
    const other = pv.keyFromSeed(rb(32));
    await expect(sendSigned({ to: alice.address, value: 1n, key: other })).to.be.revertedWithCustomError(vault, "BadSignature");
    await expect(sendSigned({ to: alice.address, value: 1n, deadline: BigInt(await time.latest()) - 1n })).to.be.revertedWithCustomError(vault, "Expired");
  });

  it("a signature for another chain or another vault does not work", async () => {
    const n = await vault.nonce(), deadline = BigInt(await time.latest()) + 1800n;
    const base = { to: alice.address, value: 1n, data: "0x", callGas: 50000n, nonce: n, deadline };
    const wrongChain = pv.signExecute({ ...base, chainId: 4663n, vault: va }, owner.secretKey);
    await expect(vault.execute(alice.address, 1n, "0x", 50000n, deadline, wrongChain, { gasLimit: 25e6 })).to.be.revertedWithCustomError(vault, "BadSignature");
    const wrongVault = pv.signExecute({ ...base, chainId, vault: alice.address }, owner.secretKey);
    await expect(vault.execute(alice.address, 1n, "0x", 50000n, deadline, wrongVault, { gasLimit: 25e6 })).to.be.revertedWithCustomError(vault, "BadSignature");
  });

  it("a failed call uses up the nonce, so the signature can't be replayed later", async () => {
    const bad = await (await ethers.getContractFactory("Reverter")).deploy();
    const n = await vault.nonce(), before = await ethers.provider.getBalance(va);
    await expect(sendSigned({ to: await bad.getAddress(), value: 1n, nonce: n })).to.emit(vault, "ExecutionFailed");
    expect(await vault.nonce()).to.equal(n + 1n);
    expect(await ethers.provider.getBalance(va)).to.equal(before);
  });

  it("refuses an all-zero (forgeable) key", async () => {
    const z = new Uint8Array(1952); z[0] = 7;   // rho set, t1 all zeros
    await expect(factory.create(z, ethers.ZeroHash)).to.be.revertedWithCustomError(vault, "BadKey");
  });

  it("refuses to run with less gas than was signed", async () => {
    await expect(sendSigned({ to: alice.address, value: 1n, callGas: 20_000_000n, gasLimit: 15_000_000 })).to.be.revertedWithCustomError(vault, "NotEnoughGas");
  });

  it("settings only through a signed self-call", async () => {
    await expect(vault.setSession(agent.address, ethers.ZeroAddress, 1n, 9999999999n)).to.be.revertedWithCustomError(vault, "OnlySelf");
    await expect(vault.rotateKey(owner.publicKey)).to.be.revertedWithCustomError(vault, "OnlySelf");
  });

  it("agent session: daily limit, reset, expiry, revoke", async () => {
    const limit = ethers.parseEther("0.01"), expiry = BigInt(await time.latest()) + 3n * 86400n;
    const data = vault.interface.encodeFunctionData("setSession", [agent.address, ethers.ZeroAddress, limit, expiry]);
    await (await sendSigned({ to: va, data, callGas: 200000n })).wait();
    const v = vault.connect(agent);
    const rc = await (await v.spend(alice.address, ethers.parseEther("0.006"))).wait();
    console.log("      agent payment gas:", String(rc.gasUsed));
    await expect(v.spend(alice.address, ethers.parseEther("0.005"))).to.be.revertedWithCustomError(vault, "OverDailyLimit");
    await expect(vault.connect(alice).spend(alice.address, 1n)).to.be.revertedWithCustomError(vault, "NotSession");
    await time.increase(86400);
    await (await v.spend(alice.address, ethers.parseEther("0.01"))).wait();
    await time.increase(3 * 86400);
    await expect(v.spend(alice.address, 1n)).to.be.revertedWithCustomError(vault, "SessionExpired");
    const revoke = vault.interface.encodeFunctionData("setSession", [ethers.ZeroAddress, ethers.ZeroAddress, 0, 0]);
    await (await sendSigned({ to: va, data: revoke, callGas: 200000n })).wait();
    await expect(v.spend(alice.address, 1n)).to.be.revertedWithCustomError(vault, "NotSession");
  });

  it("agent session with an ERC-20", async () => {
    const tok = await (await ethers.getContractFactory("MockToken")).deploy();
    await tok.mint(va, 1_000_000n);
    const expiry = BigInt(await time.latest()) + 86400n;
    const data = vault.interface.encodeFunctionData("setSession", [agent.address, await tok.getAddress(), 10_000n, expiry]);
    await (await sendSigned({ to: va, data, callGas: 200000n })).wait();
    await (await vault.connect(agent).spend(alice.address, 10_000n)).wait();
    expect(await tok.balanceOf(alice.address)).to.equal(10_000n);
    await expect(vault.connect(agent).spend(alice.address, 1n)).to.be.revertedWithCustomError(vault, "OverDailyLimit");
  });

  it("ERC-1271 isValidSignature", async () => {
    const hash = ethers.keccak256("0x1234");
    const sig = pv.signDigest(pv.messageDigest({ chainId, vault: va, hash }), owner.secretKey);
    expect(await vault.isValidSignature(hash, sig)).to.equal("0x1626ba7e");
    expect(await vault.isValidSignature(ethers.keccak256("0x99"), sig)).to.equal("0xffffffff");
  });

  it("rotates the key: old key stops, new key works, funds stay", async () => {
    const next = pv.keyFromSeed(rb(32));
    const data = vault.interface.encodeFunctionData("rotateKey", [next.publicKey]);
    const bal = await ethers.provider.getBalance(va);
    const rc = await (await sendSigned({ to: va, data, callGas: 2_000_000n })).wait();
    console.log("      rotate key gas (key registered):", String(rc.gasUsed));
    expect(await vault.keyHash()).to.equal(ethers.keccak256(next.publicKey));
    await expect(sendSigned({ to: alice.address, value: 1n })).to.be.revertedWithCustomError(vault, "BadSignature");
    await reg(next.publicKey);
    const rc2 = await (await sendSigned({ to: alice.address, value: 1n, key: next })).wait();
    console.log("      send after rotating, new key registered:", String(rc2.gasUsed));
    expect(await ethers.provider.getBalance(va)).to.equal(bal - 1n);
  });
});
