#!/usr/bin/env bash
# Build the attestation registry and the payouts contract and deploy both to
# Stellar TESTNET. The contract ids are written to deployments/testnet.json.
# Testnet only: any other network is refused. See docs/deploy-testnet.md.
set -euo pipefail

cd "$(dirname "$0")/.."

# Optional local overrides (never committed).
if [ -f .env ]; then
  set -a
  # shellcheck disable=SC1091
  . ./.env
  set +a
fi

NETWORK="${STELLAR_NETWORK:-testnet}"
RPC_URL="${STELLAR_RPC_URL:-https://soroban-testnet.stellar.org}"
PASSPHRASE="${STELLAR_NETWORK_PASSPHRASE:-Test SDF Network ; September 2015}"
SOURCE="${STELLAR_SOURCE_ACCOUNT:-asterism-deployer}"
WASM_DIR="${CARGO_TARGET_DIR:-target}/wasm32v1-none/release"

if [ "$NETWORK" != "testnet" ]; then
  echo "error: only testnet is supported (STELLAR_NETWORK=$NETWORK)" >&2
  exit 1
fi
if [ "$PASSPHRASE" != "Test SDF Network ; September 2015" ]; then
  echo "error: STELLAR_NETWORK_PASSPHRASE is not the testnet passphrase" >&2
  exit 1
fi

if ! command -v stellar >/dev/null 2>&1; then
  echo "error: the Stellar CLI ('stellar') is not installed" >&2
  exit 1
fi

# Create and fund the deployer identity on first use. The secret key stays in
# the Stellar CLI's own key store, not in this repository.
if ! stellar keys address "$SOURCE" >/dev/null 2>&1; then
  echo "Creating and funding testnet identity '$SOURCE' via friendbot..." >&2
  stellar keys generate "$SOURCE" --network testnet --fund
fi

echo "Building contracts..." >&2
stellar contract build --package attestation-registry
stellar contract build --package payouts

# deploy <wasm name> [-- constructor args]: prints the new contract id.
deploy() {
  local wasm="$WASM_DIR/$1.wasm"
  shift
  stellar contract deploy \
    --wasm "$wasm" \
    --source-account "$SOURCE" \
    --rpc-url "$RPC_URL" \
    --network-passphrase "$PASSPHRASE" \
    "$@"
}

echo "Deploying to testnet as '$SOURCE'..." >&2
REGISTRY_ID="$(deploy attestation_registry)"
PAYOUTS_ID="$(deploy payouts -- --registry "$REGISTRY_ID")"

mkdir -p deployments
cat >deployments/testnet.json <<JSON
{
  "network": "testnet",
  "registry": "$REGISTRY_ID",
  "payouts": "$PAYOUTS_ID"
}
JSON

echo "Registry contract id: $REGISTRY_ID"
echo "Payouts contract id:  $PAYOUTS_ID"
