# Security review checklist

Self-review checklist to complete before any external audit. Applies to credentials, reputation, funding and governance modules.

## Authorization

- [ ] Every state-changing contract entry point checks the caller with `require_auth`.
- [ ] Role checks read ownership from authoritative storage, never from caller-supplied arguments.
- [ ] Cross-contract calls verify the expected contract id from instance storage.

## Funds and attestations

- [ ] No path moves funds or issues attestations without an authorization check.
- [ ] Amounts and identifiers are validated before being written to storage.
- [ ] Revocation and expiry paths are covered for both single and batch records.

## Cryptography and encoding

- [ ] Hashes use the documented canonical JSON encoding.
- [ ] Merkle proofs are length-checked and leaf positions are bound to the record.
- [ ] Address strings are parsed and checksum-validated before use.

## Events and indexer

- [ ] Every state change that clients depend on emits an event.
- [ ] Event topics use stable names and match the documented schema.
- [ ] Indexer ingestion is idempotent on RPC event ids.

## Dependencies and deployment

- [ ] Dependency versions are pinned by the lockfile and reviewed for advisories.
- [ ] Testnet deployment uses a fresh key with minimal permissions.
- [ ] No secrets, mnemonics or private keys are committed.

## Documentation

- [ ] Funds-handling READMEs state prominently that the module is unaudited.
- [ ] Runbooks describe how to pause or roll back a deployment.
- [ ] Known limitations are listed in the release notes.
