# Asterism

**A certificate that pays its holder.** A training programme certifies a whole class in one Stellar transaction. Each student opens a link, proves they hold a certificate, and collects their own USDC stipend. Revoke a certificate and it stops paying.

[![CI Rust](https://github.com/Chain-Explain/Asterism/actions/workflows/ci-rust.yml/badge.svg?branch=main)](https://github.com/Chain-Explain/Asterism/actions/workflows/ci-rust.yml) [![CI TS](https://github.com/Chain-Explain/Asterism/actions/workflows/ci-ts.yml/badge.svg?branch=main)](https://github.com/Chain-Explain/Asterism/actions/workflows/ci-ts.yml) [![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

> **Testnet only. Unaudited.** The payouts contract holds funds. Do not use it with real money.

## Why

Scholarships, bootcamps and NGOs pay stipends from lists: someone collects account details, sends payments one by one, and has little proof afterwards of who was paid and why. Here the certificate is the payment instruction. The sponsor sets the money aside where everyone can see it, the organiser signs once for the whole class, and the contract pays only the named holder, only once per instalment. Unclaimed money goes back to the sponsor after the deadline.

## How to run

You need Node 22.12 or later and [pnpm](https://pnpm.io/installation). There is no wallet, server, database or API key to set up: the app talks directly to contracts already running on Stellar testnet.

```bash
git clone --depth 1 https://github.com/Chain-Explain/Asterism.git
cd Asterism
pnpm install
pnpm demo
```

`--depth 1` matters: old build output in the history makes a full clone about 650 MB.

Open the address it prints (<http://localhost:3000>, or the next free port), then:

1. Choose **Pay a class**, **Use a test account**, then **Get 50 test USDC**.
2. **Open a programme** and **Add funds**.
3. **Add a test student** two or three times, enter a course name, and **Certify class**.
4. **Revoke** one student, then **Open** another student's certificate.
5. Choose **Continue as this test student** and **Claim stipend**. Then **Try to claim again**: the contract refuses.

You can also connect [Freighter](https://www.freighter.app) set to Test Net.

Prefer a terminal? `python3 scripts/demo-testnet.py` runs the whole story, refusals and refund included, and prints an explorer link for every transaction. It takes about three minutes and needs Python 3 and [Stellar CLI](https://developers.stellar.org/docs/tools/cli) 30.

## On testnet

| Contract                                                | Id                                                         |
| ------------------------------------------------------- | ---------------------------------------------------------- |
| [Payouts](contracts/payouts/README.md)                  | `CC5MSMHNNK2ML2AI53JL4AETRFQKKQSRVANEK4SZXM7PX4ZNDX7OUF4V` |
| [Attestation registry](contracts/attestation-registry/) | `CD6YVGB2YMUQJPDLSJHAOKD36OCHKW5B2F7G4BNYGXYYPNTK5AEKZMSJ` |

A real run: [class certified](https://stellar.expert/explorer/testnet/tx/c81f48cbd48132ea0b20eeb7ce2dc4fa6f1bfb7de6f589c9c6b230c6194c989d), [stipend claimed](https://stellar.expert/explorer/testnet/tx/4d96a4d50afc8c88c8e61ea54b6b231e01d12bcf98c379dfe59012c22a0e083e), [one certificate revoked](https://stellar.expert/explorer/testnet/tx/d4321e2db712a057b8d30783c17e131e1e91eefec0784d0f0577fde559d86add), [unclaimed money refunded](https://stellar.expert/explorer/testnet/tx/20081c43a9b16522827732d9b155d9d8951735a66c81fc169171fbe44c91bd4e).

## How it works

```
sponsor --- fund ---> payouts contract --- pays ---> student
                            |                           |
                            | checks proof              | claims with a certificate link
                            v                           |
issuer -- one root --> attestation registry <-----------+
```

- **One transaction per class.** The issuer puts one Merkle root in the registry, whatever the class size. A certificate is a leaf plus a short proof.
- **A certificate is useless to anyone else.** The contract rebuilds the leaf from the address that signed the claim, so a stolen link, a changed amount or another programme all fail.
- **Revocation is per person.** The registry marks one leaf revoked and the rest of the class is unaffected.
- **First USDC, no setup.** If the student's account has no USDC trustline, the claim creates it in the same transaction. The account needs a little XLM for the reserve.
- **Names stay off chain.** Only a salted hash is published. Addresses and amounts are public once claimed.

Known limits are listed in the [contract README](contracts/payouts/README.md#what-to-know-before-using-it).

## What is new and what is not

Asterism existed before the Stellar Hacks: Full Orbit hackathon opened on 14 December 2026. [This commit](https://github.com/Chain-Explain/Asterism/commit/8658498) is the last one before it, and [this comparison](https://github.com/Chain-Explain/Asterism/compare/8658498...main) shows everything since.

- **Built during the hackathon:** the payouts contract, single-certificate revocation in the registry, the payouts web app, the testnet deployment and the demo script.
- **Built before it:** the rest of the attestation registry, the `credentials` contract, event indexer, credentials API, TypeScript SDK and the credentials web app.
- **Not started:** reputation, quadratic funding and governance. Their folders hold only a README.

The payouts app uses real testnet contracts and test USDC; nothing in it is simulated.

## Modules

| #   | Module            | Role                                                                                              | Phase |
| --- | ----------------- | ------------------------------------------------------------------------------------------------- | ----- |
| 1   | Credentials       | Issue and verify tamper-proof credentials, with revocation. Produces attestations.                | 1     |
| 2   | Reputation        | Turn open-source contribution activity into non-transferable attestations. Produces attestations. | 2     |
| 3   | Quadratic funding | Round-based grant funding with quadratic matching and Sybil resistance. Consumes attestations.    | 3     |
| 4   | Governance        | Proposals, voting, timelock, optional gasless voting. Consumes attestations.                      | 4     |

Payouts is a separate contract on top of the same registry. Each module depends only on the attestation registry, never on another module. See [docs/architecture.md](docs/architecture.md) and [ROADMAP.md](ROADMAP.md).

## Develop

Needs Rust (pinned in `rust-toolchain.toml`), Stellar CLI 30, Node 22.12+, pnpm, [just](https://github.com/casey/just) and a local PostgreSQL. See [docs/development.md](docs/development.md).

```bash
just setup
just lint
just test
```

## Documentation

- [Architecture](docs/architecture.md)
- [Local development](docs/development.md)
- [Credentials quickstart](docs/credentials-quickstart.md)
- [Credentials API](docs/api.md)
- [Deploying to testnet](docs/deploy-testnet.md)
- [Contract benchmarks](docs/benchmarks.md)
- [Design RFCs](docs/rfcs/README.md)

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Report vulnerabilities as described in [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE)
