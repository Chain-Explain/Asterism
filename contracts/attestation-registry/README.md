# attestation-registry

The Soroban contract at the base of Asterism. It registers schemas and issues, reads, verifies and revokes attestations, singly or in Merkle batches.

The data model is defined in RFC 0001 and the TTL policy in RFC 0002, both under [docs/rfcs](../../docs/rfcs). The storage layout and events are documented at the top of `src/lib.rs`.

Testnet only. Unaudited.
