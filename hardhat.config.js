require("@nomicfoundation/hardhat-ethers");
require("@nomicfoundation/hardhat-chai-matchers");
module.exports = {
  solidity: { version: "0.8.24", settings: { optimizer: { enabled: true, runs: 1 }, evmVersion: "cancun" } },
  networks: {
    hardhat: { blockGasLimit: 100_000_000, allowUnlimitedContractSize: false, chainId: Number(process.env.LOCAL_CHAIN_ID || 31337) },
    local: { url: process.env.LOCAL_RPC || "http://127.0.0.1:8646" },
    testnet: { url: process.env.RPC_URL || "https://rpc.testnet.chain.robinhood.com/rpc", chainId: 46630, accounts: process.env.DEPLOYER_KEY ? [process.env.DEPLOYER_KEY] : [] },
    robinhood: { url: process.env.RPC_URL || "https://rpc.mainnet.chain.robinhood.com", chainId: 4663, accounts: process.env.DEPLOYER_KEY ? [process.env.DEPLOYER_KEY] : [] },
  },
  mocha: { timeout: 600000 },
};
