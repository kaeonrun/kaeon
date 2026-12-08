// Deploys PQKeyStore, PQVerifier, PQVaultFactory and PQSubscriptions (Pro 20 USDG, Team 100 USDG, 30 days)
// and writes deployments/<chainId>.json.
// npx hardhat run scripts/deploy.js --network testnet   (DEPLOYER_KEY in the environment; TREASURY overrides the default treasury)
const { ethers } = require("hardhat");
const fs = require("node:fs"), path = require("node:path");

async function main() {
  const [d] = await ethers.getSigners();
  const { chainId } = await ethers.provider.getNetwork();
  console.log("deployer", d.address, "chain", String(chainId), "balance", ethers.formatEther(await ethers.provider.getBalance(d.address)));
  const keys = await (await ethers.getContractFactory("PQKeyStore")).deploy(); await keys.waitForDeployment();
  const verifier = await (await ethers.getContractFactory("PQVerifier")).deploy(await keys.getAddress()); await verifier.waitForDeployment();
  const factory = await (await ethers.getContractFactory("PQVaultFactory")).deploy(await verifier.getAddress()); await factory.waitForDeployment();
  const USDG = { 46630: "0x7E955252E15c84f5768B83c41a71F9eba181802F", 4663: "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168" };
  let token = process.env.PLANS_TOKEN || USDG[Number(chainId)];
  if (!token || process.env.MOCK_TOKEN === "1") { const m = await (await ethers.getContractFactory("MockUSDG")).deploy(); await m.waitForDeployment(); token = await m.getAddress(); } // local chains
  const treasury = process.env.TREASURY || "0xBdDCc8c84BBCb8969392867796E7E70D62Ccf1E6";   // Kaeon treasury (set 2026-12-08)
  const subs = await (await ethers.getContractFactory("PQSubscriptions")).deploy(token, treasury); await subs.waitForDeployment();
  await (await subs.setPlan(1, 20_000_000n, 30 * 86400, 1, true)).wait();   // Pro: 20 USDG / 30 days, 1 vault
  await (await subs.setPlan(2, 100_000_000n, 30 * 86400, 5, true)).wait();  // Team: 100 USDG / 30 days, 5 vaults
  const block = (await subs.deploymentTransaction().wait()).blockNumber;
  const out = { chainId: Number(chainId), keyStore: await keys.getAddress(), verifier: await verifier.getAddress(), factory: await factory.getAddress(),
    subscriptions: await subs.getAddress(), token, treasury, block, deployedAt: new Date().toISOString() };
  fs.mkdirSync(path.join(__dirname, "..", "deployments"), { recursive: true });
  fs.writeFileSync(path.join(__dirname, "..", "deployments", `${chainId}.json`), JSON.stringify(out, null, 2));
  console.log(out);
}
main().catch((e) => { console.error(e); process.exit(1); });
