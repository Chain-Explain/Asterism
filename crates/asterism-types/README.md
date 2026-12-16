# asterism-types

Shared Asterism types (see [RFC 0001](../../docs/rfcs)). The crate is `no_std`, so contracts can depend on it directly, and services use the same types through `soroban-sdk`'s host-side build.

It defines the schema and attestation records (`Schema`, `Attestation`, `Commitment`, `Status`), their id types, the shared size limits and `INTERFACE_VERSION`.

Testnet only. Unaudited.
