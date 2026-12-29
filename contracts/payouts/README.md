# payouts

A certificate that pays its holder. A sponsor funds a program, a training organisation certifies a whole cohort with one Merkle root, and each student claims their stipend by proving they are in it. Revoking a certificate stops it paying.

> **Unaudited. Testnet only.** This contract holds funds. Do not use it with real value.

## Flow

1. **Sponsor:** `create_program(sponsor, issuer, schema_id, token, deadline)`, then `fund(from, id, amount)`. Anyone can top a program up.
2. **Issuer:** build one leaf per student with `entitlement_leaf(...)`, then put the Merkle root on chain with the registry's `issue_batch`. Cost does not grow with the cohort.
3. **Student:** `claim(recipient, id, attestation_id, period, amount, certificate_hash, proof)`. If the token is a Stellar asset and the student's account has no trustline, the claim creates it, provided the account has enough XLM for the reserve.
4. **Issuer, if needed:** the registry's `revoke_leaf` stops one certificate, and `revoke` stops the whole batch.
5. **After the deadline:** `refund(id)` returns what is left to the sponsor. Anyone can call it.

## Guarantees

- One payment per person, per program, per `period`, however many batches include them. Monthly stipends use a new period each month.
- A certificate pays only its named recipient, only the certified amount, and only in the program it was issued for.
- Programs cannot spend each other's funds.
- A failed payment does not use up the certificate.
- There is no admin key.

## What to know before using it

- **The issuer is trusted.** It decides who is paid and how much, up to the program balance.
- **Revocation is not retroactive.** It stops future claims; money already paid is not taken back.
- **First come, first served.** The contract cannot see the size of a batch, so it does not check that a program is funded for everyone in it.
- **Simultaneous creation can clash.** Programmes and batches are numbered in order, so two created in the same ledger can target the same number and the later transaction fails without changing anything. Clients should prepare it again, as the web app and demo script do.
- **Claims are public.** The recipient, amount and certificate hash are visible on chain. Keep personal data in the off-chain certificate, and include a random salt so its hash cannot be guessed.

Depends only on the attestation registry ([RFC 0001](../../docs/rfcs/0001-attestation-model.md)). Storage layout, events and error codes are documented in `src/lib.rs`.

```bash
cargo test -p payouts
```
