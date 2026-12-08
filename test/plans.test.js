const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");

// Pro and Team plans: pay in USDG, renew by keeper, cancel, team seats, and a real vault subscribing
// through two signed actions (approve, then subscribe).
describe("PQSubscriptions", function () {
  const DAY = 86400, PRO = 1, TEAM = 2, P = 20_000_000n, T = 100_000_000n;
  let subs, usdg, owner, treasury, a, b, c, d, e, keeper;
  beforeEach(async () => {
    [owner, treasury, a, b, c, d, e, keeper] = await ethers.getSigners();
    usdg = await (await ethers.getContractFactory("MockUSDG")).deploy();
    subs = await (await ethers.getContractFactory("PQSubscriptions")).deploy(await usdg.getAddress(), treasury.address);
    await subs.setPlan(PRO, P, 30 * DAY, 1, true); await subs.setPlan(TEAM, T, 30 * DAY, 5, true);
    for (const s of [a, b, c, d, e]) { await usdg.mint(s.address, 1_000_000_000n); await usdg.connect(s).approve(await subs.getAddress(), 2n ** 255n); }
  });

  it("subscribe pays the treasury and sets 30 days; same plan again extends", async () => {
    await subs.connect(a).subscribe(PRO, P);
    expect(await usdg.balanceOf(treasury.address)).to.equal(P);
    const [plan, payer, until] = await subs.planOf(a.address);
    expect(plan).to.equal(PRO); expect(payer).to.equal(a.address);
    await subs.connect(a).subscribe(PRO, P);
    expect((await subs.subs(a.address)).paidUntil).to.equal(until + BigInt(30 * DAY));
  });
  it("renew only in the last two days, by anyone; cancel stops it, paid time stays", async () => {
    await subs.connect(a).subscribe(PRO, P);
    await expect(subs.connect(keeper).renew(a.address)).to.be.revertedWithCustomError(subs, "NotDue");
    await time.increase(28 * DAY + 60);
    await subs.connect(keeper).renew(a.address);
    expect(await usdg.balanceOf(treasury.address)).to.equal(2n * P);
    await subs.connect(a).cancel();
    await time.increase(29 * DAY);
    await expect(subs.connect(keeper).renew(a.address)).to.be.revertedWithCustomError(subs, "NoRenewal");
    expect((await subs.planOf(a.address))[0]).to.equal(PRO); // still paid up
    await time.increase(3 * DAY);
    expect((await subs.planOf(a.address))[0]).to.equal(0);
  });
  it("a renewal with no allowance or balance fails and changes nothing", async () => {
    await subs.connect(a).subscribe(PRO, P);
    await usdg.connect(a).approve(await subs.getAddress(), 0);
    await time.increase(29 * DAY);
    await expect(subs.renew(a.address)).to.be.revertedWithCustomError(subs, "PaymentFailed");
    expect(await usdg.balanceOf(treasury.address)).to.equal(P);
  });
  it("team: up to 4 members share the plan; Pro has no seats; members can leave", async () => {
    await subs.connect(a).subscribe(TEAM, T);
    for (const m of [b, c, d, e]) { await subs.connect(a).addMember(m.address); expect((await subs.planOf(m.address))[0]).to.equal(0); await subs.connect(m).join(a.address); }
    await expect(subs.connect(a).addMember(owner.address)).to.be.revertedWithCustomError(subs, "TooManyMembers");
    const [plan, payer] = await subs.planOf(c.address); expect(plan).to.equal(TEAM); expect(payer).to.equal(a.address);
    await expect(subs.connect(a).subscribe(PRO, P)).to.be.revertedWithCustomError(subs, "TooManyMembers");
    await subs.connect(c).removeMember(c.address); expect((await subs.planOf(c.address))[0]).to.equal(0);
    await subs.connect(b).subscribe(PRO, P); await expect(subs.connect(b).addMember(c.address)).to.be.revertedWithCustomError(subs, "TooManyMembers");
    await expect(subs.connect(b).removeMember(d.address)).to.be.revertedWithCustomError(subs, "BadMember");
  });
  it("a price rise doesn't reach existing subscribers through their approval; long-lapsed plans don't renew", async () => {
    await subs.connect(a).subscribe(PRO, P); await subs.connect(b).subscribe(PRO, P);
    await subs.setPlan(PRO, 240_000_000n, 30 * DAY, 1, true);
    await time.increase(29 * DAY); const t0 = await usdg.balanceOf(treasury.address);
    await subs.renew(a.address); expect((await usdg.balanceOf(treasury.address)) - t0).to.equal(P);
    await time.increase(5 * DAY);   // b is now 4 days past its end
    await expect(subs.renew(b.address)).to.be.revertedWithCustomError(subs, "Lapsed");
    await expect(subs.setPlan(3, 1, DAY, 1, true)).to.be.revertedWithCustomError(subs, "NoSuchPlan");
  });
  it("only the owner sets plans and the treasury", async () => {
    await expect(subs.connect(a).setPlan(PRO, 1, 1, 1, true)).to.be.revertedWithCustomError(subs, "NotOwner");
    await expect(subs.connect(a).setTreasury(a.address)).to.be.revertedWithCustomError(subs, "NotOwner");
    await subs.setPlan(PRO, P, 30 * DAY, 1, false);
    await expect(subs.connect(a).subscribe(PRO, P)).to.be.revertedWithCustomError(subs, "NoSuchPlan");
  });
  it("invites need consent; a team owner can't be pulled into another team", async () => {
    await subs.connect(a).subscribe(TEAM, T); await subs.connect(b).subscribe(TEAM, T);
    await expect(subs.connect(c).join(a.address)).to.be.revertedWithCustomError(subs, "BadMember");  // not invited
    await subs.connect(b).addMember(c.address); await subs.connect(c).join(b.address);
    await subs.connect(a).addMember(b.address);
    await expect(subs.connect(b).join(a.address)).to.be.revertedWithCustomError(subs, "BadMember");  // b runs a team
    await subs.connect(a).addMember(c.address);
    await expect(subs.connect(c).join(a.address)).to.be.revertedWithCustomError(subs, "BadMember");  // already in b's team
  });
  it("a shorter period or higher price never reaches existing subscribers; maxPrice blocks a front-run rise", async () => {
    await subs.connect(a).subscribe(PRO, P);
    await subs.setPlan(PRO, P, 3 * DAY, 1, true);
    await time.increase(28 * DAY + 60); const u0 = (await subs.subs(a.address)).paidUntil;
    await subs.renew(a.address);
    expect((await subs.subs(a.address)).paidUntil).to.equal(u0 + BigInt(30 * DAY));
    await expect(subs.renew(a.address)).to.be.revertedWithCustomError(subs, "NotDue");
    await subs.setPlan(PRO, 2n * P, 30 * DAY, 1, true);
    await expect(subs.connect(b).subscribe(PRO, P)).to.be.revertedWithCustomError(subs, "PriceAboveMax");
  });
  it("switching plans credits the unused time; two-step owner handover", async () => {
    await subs.connect(a).subscribe(PRO, P);
    await time.increase(15 * DAY);
    await subs.connect(a).subscribe(TEAM, T);
    const now = BigInt(await time.latest()), until = (await subs.subs(a.address)).paidUntil;
    const credit = until - now - BigInt(30 * DAY);   // ~15 days of Pro at Pro's price, in Team seconds = 3 days
    expect(credit > BigInt(3 * DAY - 120) && credit <= BigInt(3 * DAY)).to.equal(true);
    await subs.setOwner(b.address); expect(await subs.owner()).to.equal(owner.address);
    await expect(subs.connect(c).acceptOwner()).to.be.revertedWithCustomError(subs, "NotOwner");
    await subs.connect(b).acceptOwner(); expect(await subs.owner()).to.equal(b.address);
    await expect(subs.connect(b).setTreasury(ethers.ZeroAddress)).to.be.revertedWithCustomError(subs, "BadAddress");
  });
  it("credit follows the plan period; renew stores what it charged; free plans can't exist", async () => {
    await subs.setPlan(3, 200_000_000n, 365 * DAY, 1, true);
    await subs.connect(a).subscribe(3, 200_000_000n);
    await subs.connect(a).subscribe(PRO, P);
    const left = (await subs.subs(a.address)).paidUntil - BigInt(await time.latest());
    expect(left < BigInt(30 * DAY + 366 * DAY)).to.equal(true);   // about 30 + 365 days, not 3,650
    await expect(subs.setPlan(PRO, 0, 30 * DAY, 1, true)).to.be.revertedWithCustomError(subs, "NoSuchPlan");
    await subs.connect(b).subscribe(TEAM, T); await subs.setPlan(TEAM, 25_000_000n, 30 * DAY, 5, true);
    await time.increase(29 * DAY); await subs.renew(b.address);
    expect((await subs.subs(b.address)).price).to.equal(25_000_000n);
  });
  it("invites are per team and can be withdrawn", async () => {
    await subs.connect(a).subscribe(TEAM, T); await subs.connect(b).subscribe(TEAM, T);
    await subs.connect(a).addMember(c.address); await subs.connect(b).addMember(c.address);
    await subs.connect(a).withdrawInvite(c.address);
    await expect(subs.connect(c).join(a.address)).to.be.revertedWithCustomError(subs, "BadMember");
    await subs.connect(c).join(b.address); expect((await subs.planOf(c.address))[1]).to.equal(b.address);
  });
  it("a real vault subscribes with two signed actions", async function () {
    this.timeout(300000);
    const pv = await import("../signer/pqvault.mjs"), rb = (await import("@noble/hashes/utils.js")).randomBytes;
    const keys = await (await ethers.getContractFactory("PQKeyStore")).deploy();
    const verifier = await (await ethers.getContractFactory("PQVerifier")).deploy(await keys.getAddress());
    const factory = await (await ethers.getContractFactory("PQVaultFactory")).deploy(await verifier.getAddress());
    const k = pv.keyFromSeed(rb(32));
    const va = await factory.create.staticCall(k.publicKey, ethers.ZeroHash); await (await factory.create(k.publicKey, ethers.ZeroHash)).wait();
    expect(await factory.isVault(va)).to.equal(true); expect(await factory.isVault(a.address)).to.equal(false);
    const vault = await ethers.getContractAt("PQVault", va), chainId = (await ethers.provider.getNetwork()).chainId;
    await usdg.mint(va, 100_000_000n);
    const run = async (to, data) => { const nonce = await vault.nonce(), deadline = BigInt((await time.latest()) + 1800), callGas = 200000n;
      const sig = pv.signExecute({ chainId, vault: va, to, value: 0n, data, callGas, nonce, deadline }, k.secretKey);
      await (await vault.connect(keeper).execute(to, 0n, data, callGas, deadline, sig, { gasLimit: 25e6 })).wait(); };
    await run(await usdg.getAddress(), usdg.interface.encodeFunctionData("approve", [await subs.getAddress(), 12n * P]));
    await run(await subs.getAddress(), subs.interface.encodeFunctionData("subscribe", [PRO, P]));
    expect((await subs.planOf(va))[0]).to.equal(PRO);
    expect(await usdg.balanceOf(va)).to.equal(80_000_000n);
    await time.increase(29 * DAY); await subs.connect(keeper).renew(va);
    expect(await usdg.balanceOf(treasury.address)).to.equal(2n * P);
  });
});
