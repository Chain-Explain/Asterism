# Local setup troubleshooting

Common errors seen while following [development.md](development.md) on a clean machine, and the fix for each. Versions come from `rust-toolchain.toml` and `package.json`; keep them pinned rather than upgrading ad hoc.

## `error: target wasm32v1-none not found`

The Rust toolchain is installed but the contract target is missing.

```text
error[E0463]: can't find crate for `core`
error: the `wasm32v1-none` target may not be installed
```

Fix:

```bash
rustup show active-toolchain
rustup target add wasm32v1-none
```

`rust-toolchain.toml` already lists the target, so a fresh `rustup show active-toolchain` normally installs it.

## `pg_isready: command not found` or `just db-up` fails

`just db-up` starts nothing; it expects a native PostgreSQL client and a running server.

```text
pg_isready: no response from server
psql: command not found
```

Fix: install PostgreSQL client tools and start the local server, then rerun `just db-up`. Verify with `pg_isready`. The indexer's `DATABASE_URL` defaults to `postgres://localhost:5432/asterism`.

## `ERR_PNPM_UNSUPPORTED_ENGINE` / wrong pnpm version

The repo pins Node 22+ and a pnpm version in `package.json`.

```text
ERR_PNPM_UNSUPPORTED_ENGINE: Unsupported environment
```

Fix:

```bash
node --version   # must be >= 22
corepack enable
corepack prepare pnpm@11.5.2 --activate
pnpm --version
```

Then rerun `just setup`.

## `stellar: command not found` or `error: unsupported network`

Contract builds and deploys need the Stellar CLI, and deploys are testnet-only.

```text
stellar: command not found
error: unsupported network: mainnet
```

Fix: install a current Stellar CLI and confirm `stellar --version`. Use `just deploy-testnet`; the script refuses any network other than testnet.

## `just: command not found`

The command runner is not installed.

Fix: install `just` (for example `cargo install just` or your package manager), then run `just --list` to confirm the recipes load.
