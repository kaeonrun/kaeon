# Kaeon

A post-quantum vault on Robinhood Chain. Funds move only when an ML-DSA-65 key signs, and the contract checks that signature itself in the EVM. Agents get a daily allowance instead of your key.

Site: https://kaeon.run

## What is in this repo

| Folder | What it is |
|---|---|
| `contracts/` | `PQVault` (the vault), `PQVerifier` + `MLDSA65` (on-chain ML-DSA-65 verification), `PQKeyStore` (public key stored once), `PQVaultFactory`, `PQSubscriptions` (Pro/Team plans paid in USDG) |
| `wallet/` | Browser wallet. Keys are made and encrypted on your computer. |
| `signer/` | Node helpers to sign vault actions and pay x402 APIs from an agent allowance |
| `agent/` | `kaeon`, a terminal coding agent (diff before every change, asks before every command, never writes into `.git`) |
| `server/` | Site server, relayer for Pro/Team, alerts, shared model key with daily limits |
| `site/` | Landing page and docs, built with `node site/build.mjs` |

## Measured costs

| Action | Gas |
|---|---|
| Owner action (ML-DSA-65 verified on-chain) | ~3.69M |
| Agent payment from allowance | ~64k |
| Create a vault | ~1.56M |

## Run it

```sh
npm install --legacy-peer-deps
npx hardhat test              # contract tests
node scripts/e2e-plans.mjs    # Pro/Team end to end on a local node
node site/build.mjs           # build the site
node server/index.mjs         # http://127.0.0.1:8300
```

## Limits, said up front

- Robinhood Chain itself still runs on ECDSA. Kaeon protects what the vault holds, not the chain.
- An agent key can spend its daily limit if it leaks.
- A lost owner key has no recovery.
- Mainnet beta: keep at most 0.05 ETH in a vault.
- The contracts have been reviewed internally, not by an outside auditor.

## License

MIT
