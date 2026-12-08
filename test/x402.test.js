const { expect } = require("chai");
const { ethers } = require("hardhat");
const http = require("node:http");

// End to end on the local chain: an x402 seller, an agent with a vault session, two paid calls,
// a third refused by the on-chain daily limit and an unknown receiver refused before anything moves.
describe("payingFetch (x402 from a vault allowance)", function () {
  let pv, pf, rb, server, url, usdg, vault, agentW, seller, chainId;
  before(async () => {
    pv = await import("../signer/pqvault.mjs"); pf = await import("../signer/payingFetch.mjs"); rb = (await import("@noble/hashes/utils.js")).randomBytes;
    const [deployer, sellerS] = await ethers.getSigners(); seller = sellerS;
    chainId = (await ethers.provider.getNetwork()).chainId;
    const keys = await (await ethers.getContractFactory("PQKeyStore")).deploy();
    const verifier = await (await ethers.getContractFactory("PQVerifier")).deploy(await keys.getAddress());
    const factory = await (await ethers.getContractFactory("PQVaultFactory")).deploy(await verifier.getAddress());
    usdg = await (await ethers.getContractFactory("MockUSDG")).deploy();
    const owner = pv.keyFromSeed(rb(32));
    const va = await factory.create.staticCall(owner.publicKey, ethers.ZeroHash); await (await factory.create(owner.publicKey, ethers.ZeroHash)).wait();
    vault = await ethers.getContractAt("PQVault", va);
    await usdg.mint(va, 1_000_000n);
    agentW = ethers.Wallet.createRandom().connect(ethers.provider);
    await deployer.sendTransaction({ to: agentW.address, value: ethers.parseEther("1") });
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    const data = vault.interface.encodeFunctionData("setSession", [agentW.address, await usdg.getAddress(), 25_000n, BigInt(now + 86400)]);
    const deadline = BigInt(now + 1800), callGas = 200000n;
    const sig = pv.signExecute({ chainId, vault: va, to: va, value: 0n, data, callGas, nonce: 0n, deadline }, owner.secretKey);
    await (await vault.execute(va, 0n, data, callGas, deadline, sig, { gasLimit: 25e6 })).wait();

    const terms = { x402Version: 1, accepts: [{ scheme: "exact", network: `eip155:${chainId}`, maxAmountRequired: "10000", payTo: seller.address,
      asset: await usdg.getAddress(), maxTimeoutSeconds: 120, extra: { name: "Global Dollar", version: "1" } }] };
    server = http.createServer(async (req, res) => {
      const pay = req.headers["x-payment"];
      if (!pay) { res.writeHead(402, { "content-type": "application/json" }); return res.end(JSON.stringify(terms)); }
      try {
        const { payload: { signature, authorization: a } } = JSON.parse(Buffer.from(pay, "base64").toString());
        await (await usdg.connect(seller).transferWithAuthorization(a.from, a.to, a.value, a.validAfter, a.validBefore, a.nonce, signature)).wait();
        res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ answer: 42 }));
      } catch (e) { res.writeHead(402); res.end(JSON.stringify({ error: e.message })); }
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    url = `http://127.0.0.1:${server.address().port}/tool`;
  });
  after(() => server.close());

  it("pays twice from the allowance, then the daily limit stops it", async () => {
    const pay = pf.payingFetch({ wallet: agentW, vault: await vault.getAddress(), asset: await usdg.getAddress(), network: `eip155:${chainId}`, maxPerPayment: 10_000n, payTo: [seller.address] });
    for (let i = 0; i < 2; i++) { const r = await pay(url); expect(r.status).to.equal(200); expect((await r.json()).answer).to.equal(42); }
    expect(await usdg.balanceOf(seller.address)).to.equal(20_000n);
    await expect(pay(url)).to.be.rejected; // the vault refuses: 30,000 would pass the 25,000 daily limit
    expect(await usdg.balanceOf(seller.address)).to.equal(20_000n);
  });
  it("refuses an unknown receiver and an over-max offer before anything moves", async () => {
    const before = await usdg.balanceOf(await vault.getAddress());
    const p1 = pf.payingFetch({ wallet: agentW, vault: await vault.getAddress(), asset: await usdg.getAddress(), network: `eip155:${chainId}`, maxPerPayment: 10_000n, payTo: [agentW.address] });
    await expect(p1(url)).to.be.rejectedWith(/not in payTo/);
    const p2 = pf.payingFetch({ wallet: agentW, vault: await vault.getAddress(), asset: await usdg.getAddress(), network: `eip155:${chainId}`, maxPerPayment: 9_999n });
    await expect(p2(url)).to.be.rejectedWith(/over maxPerPayment/);
    expect(await usdg.balanceOf(await vault.getAddress())).to.equal(before);
  });
});
