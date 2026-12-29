# Deploying to Stellar testnet

Testnet only. The script refuses any other network, and mainnet is not supported.

## Confirmed endpoints

Checked against the live testnet RPC (`getNetwork`, `getHealth`) and the Stellar CLI 30.0.1:

| Item               | Value                                                                  |
| ------------------ | ---------------------------------------------------------------------- |
| RPC URL            | `https://soroban-testnet.stellar.org`                                  |
| Network passphrase | `Test SDF Network ; September 2015`                                    |
| Friendbot          | `https://friendbot.stellar.org` (the RPC reports it as `friendbotUrl`) |

The testnet RPC reported a `ledgerRetentionWindow` of 120960 ledgers (about 7 days) when checked. This is why the indexer must persist every event from the first deployment (CLAUDE.md section 6 item 3). Re-check before relying on it.

## Current deployment

Deployed 2026-12-29. The ids are also in [`deployments/testnet.json`](../deployments/testnet.json).

| Contract               | Id                                                         |
| ---------------------- | ---------------------------------------------------------- |
| `attestation-registry` | `CD6YVGB2YMUQJPDLSJHAOKD36OCHKW5B2F7G4BNYGXYYPNTK5AEKZMSJ` |
| `payouts`              | `CC5MSMHNNK2ML2AI53JL4AETRFQKKQSRVANEK4SZXM7PX4ZNDX7OUF4V` |

`credentials` is not deployed. Testnet is reset from time to time, which removes contracts; deploy again if these ids stop working.

## Try it

```bash
just demo-testnet
```

This creates throwaway accounts and runs the whole payouts story with real testnet transactions and test USDC, printing an explorer link for each. It takes two to three minutes and needs only Python 3 and the Stellar CLI. Refused claims have no transaction link because the network rejects them in simulation, before they are sent.

## Prerequisites

- Rust toolchain from `rust-toolchain.toml` (includes the `wasm32v1-none` target)
- [Stellar CLI](https://developers.stellar.org/docs/tools/cli) (`stellar`) 30 or later

## Deploy

```bash
cp .env.example .env   # optional; the defaults already point at testnet
just deploy-testnet
```

The script (`scripts/deploy-testnet.sh`):

1. Refuses to run unless `STELLAR_NETWORK` is `testnet` and the passphrase is the testnet one.
2. Creates the identity named by `STELLAR_SOURCE_ACCOUNT` (default `asterism-deployer`) with `stellar keys generate --network testnet --fund` if it does not exist. Friendbot funds it. The secret key lives in the Stellar CLI's key store, never in this repository.
3. Builds the registry and payouts contracts with `stellar contract build`.
4. Deploys the registry, then payouts bound to that registry, prints both ids and writes them to `deployments/testnet.json`.

## Configuration

All values are in `.env.example`. `.env` is git-ignored. Do not put secret keys in any file in this repository; use testnet identities only.

## Not covered

- Mainnet deployment.
- Contract upgrades. The contracts cannot be upgraded; a new deployment gets new ids.
- Deploying the `credentials` contract.
