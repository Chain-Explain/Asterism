#![no_std]
//! Payouts: a certificate that pays its holder.
//!
//! **Unaudited. Testnet only.** This contract holds funds.
//!
//! A sponsor opens a program that trusts one certificate issuer and one
//! registry schema, and funds it with a token. The issuer certifies a whole
//! cohort by putting one Merkle root in the attestation registry. Each holder
//! then claims their own amount by proving their entitlement is in that batch.
//! If the issuer revokes the certificate (or the whole batch), or it expires,
//! it stops paying. After the deadline the sponsor takes back what is left.
//!
//! # Entitlements
//!
//! A batch leaf is the XDR encoding of an [`Entitlement`]. `claim` never
//! accepts leaf bytes from the caller: it rebuilds them from the caller's
//! authenticated address and the claim arguments, so a proof is useless to
//! anyone but its recipient. The leaf names this contract and the program, so
//! it cannot be replayed against another program that trusts the same issuer.
//! `entitlement_leaf` returns the exact bytes for tools that build batches.
//!
//! # Rules
//!
//! - One payment per recipient, per program, per `period`, even if the issuer
//!   puts the same person in several batches. A monthly stipend uses a new
//!   period (and normally a new batch) each month.
//! - A payment never exceeds the program's own balance, so programs sharing
//!   this contract cannot spend each other's funds.
//! - Funds can leave only by `claim` before the deadline or `refund` after it.
//!   There is no admin.
//!
//! The issuer decides who is paid and how much, up to the program balance.
//! Sponsors must trust the issuer they name.
//!
//! # Storage layout
//!
//! | Key                                | Storage    | Value     | Written by                                     |
//! | ---------------------------------- | ---------- | --------- | ---------------------------------------------- |
//! | `Registry`                         | Instance   | `Address` | constructor                                    |
//! | `ProgramCount`                     | Instance   | `u64`     | `create_program`                               |
//! | `Program(id)`                      | Persistent | `Program` | `create_program`, `fund`, `claim`, `refund`    |
//! | `Claimed(id, recipient, period)`   | Persistent | `i128`    | `claim` (the amount paid)                      |
//!
//! `Claimed` entries may be archived. The ledger never reports an archived
//! entry as absent, so archival cannot enable a second claim.
//!
//! Events: `program_created`, `funded`, `claimed`, `refunded`.

use asterism_types::{
    Attestation, AttestationId, Error as RegistryError, Schema, SchemaId, MAX_PROOF_LEN,
};
use soroban_sdk::{
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype,
    token::{StellarAssetClient, TokenClient},
    xdr::ToXdr,
    Address, Bytes, BytesN, Env, Vec,
};

/// Placeholder TTL values from RFC 0002, matching the registry.
const TTL_THRESHOLD: u32 = 518_400;
const DEFAULT_TTL_LEDGERS: u32 = 3_110_400;

/// Longest time between creation and deadline (two years), so that a mistyped
/// deadline cannot lock a sponsor's funds for good.
pub const MAX_DURATION_SECS: u64 = 2 * 365 * 24 * 60 * 60;

/// The part of the attestation registry this contract uses.
#[contractclient(name = "RegistryClient")]
pub trait RegistryInterface {
    fn get_schema(env: Env, id: SchemaId) -> Result<Schema, RegistryError>;
    fn get(env: Env, id: AttestationId) -> Result<Attestation, RegistryError>;
    fn verify_inclusion(
        env: Env,
        id: AttestationId,
        leaf: Bytes,
        proof: Vec<BytesN<32>>,
    ) -> Result<bool, RegistryError>;
}

pub type ProgramId = u64;

/// A funded stipend program.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Program {
    /// Receives the remaining balance after the deadline.
    pub sponsor: Address,
    /// The only issuer whose certificates this program pays.
    pub issuer: Address,
    /// The only registry schema this program accepts.
    pub schema_id: SchemaId,
    pub token: Address,
    /// Funds still available to claims.
    pub balance: i128,
    /// Unix seconds. Claims are accepted strictly before it, refunds from it on.
    pub deadline: u64,
}

/// What one certificate entitles its holder to. Its XDR encoding is the batch leaf.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Entitlement {
    /// This payouts contract.
    pub payouts: Address,
    pub program_id: ProgramId,
    pub recipient: Address,
    /// Which instalment this is, for example 1 for the first month.
    pub period: u32,
    pub amount: i128,
    /// SHA-256 of the off-chain certificate, which may hold personal data.
    pub certificate_hash: BytesN<32>,
}

/// Payouts errors. Codes are stable and append-only.
#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    ProgramNotFound = 1,
    SchemaNotFound = 2,
    /// Programs need a schema whose certificates can be revoked.
    SchemaNotRevocable = 3,
    /// The deadline is not in the future or is more than `MAX_DURATION_SECS` away.
    InvalidDeadline = 4,
    InvalidAmount = 5,
    /// The deadline has passed.
    ProgramEnded = 6,
    /// The deadline has not passed yet.
    ProgramActive = 7,
    AlreadyClaimed = 8,
    InsufficientFunds = 9,
    AttestationNotFound = 10,
    /// The batch was issued by someone else or under another schema.
    UntrustedCertificate = 11,
    /// The proof does not show this entitlement in the batch.
    InvalidProof = 12,
    /// The certificate or its batch was revoked or has expired.
    CertificateNotValid = 13,
    NothingToRefund = 14,
    /// The token refused the payment, for example because the recipient has no
    /// trustline and not enough XLM for the reserve of a new one.
    TransferFailed = 15,
    RegistryFailed = 16,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Registry,
    ProgramCount,
    Program(ProgramId),
    Claimed(ProgramId, Address, u32),
}

#[contractevent]
pub struct ProgramCreated {
    #[topic]
    pub id: ProgramId,
    pub sponsor: Address,
    pub issuer: Address,
    pub schema_id: SchemaId,
    pub token: Address,
    pub deadline: u64,
}

#[contractevent]
pub struct Funded {
    #[topic]
    pub id: ProgramId,
    pub from: Address,
    pub amount: i128,
}

#[contractevent]
pub struct Claimed {
    #[topic]
    pub id: ProgramId,
    #[topic]
    pub recipient: Address,
    pub period: u32,
    pub amount: i128,
    pub attestation_id: AttestationId,
}

#[contractevent]
pub struct Refunded {
    #[topic]
    pub id: ProgramId,
    pub sponsor: Address,
    pub amount: i128,
}

#[contract]
pub struct Payouts;

#[contractimpl]
impl Payouts {
    /// Binds this contract to one attestation registry for its lifetime.
    pub fn __constructor(env: Env, registry: Address) {
        env.storage().instance().set(&DataKey::Registry, &registry);
    }

    /// The attestation registry whose certificates this contract accepts.
    pub fn registry(env: Env) -> Result<Address, Error> {
        env.storage()
            .instance()
            .get(&DataKey::Registry)
            .ok_or(Error::RegistryFailed)
    }

    /// Opens an unfunded program and returns its id. `sponsor` must authorize
    /// the call. The schema must exist and be revocable.
    pub fn create_program(
        env: Env,
        sponsor: Address,
        issuer: Address,
        schema_id: SchemaId,
        token: Address,
        deadline: u64,
    ) -> Result<ProgramId, Error> {
        sponsor.require_auth();
        let now = env.ledger().timestamp();
        if deadline <= now || deadline > now.saturating_add(MAX_DURATION_SECS) {
            return Err(Error::InvalidDeadline);
        }
        let schema = match registry(&env)?.try_get_schema(&schema_id) {
            Ok(Ok(schema)) => schema,
            Err(Ok(RegistryError::SchemaNotFound)) => return Err(Error::SchemaNotFound),
            _ => return Err(Error::RegistryFailed),
        };
        if !schema.revocable {
            return Err(Error::SchemaNotRevocable);
        }

        let id = next_program_id(&env);
        let program = Program {
            sponsor: sponsor.clone(),
            issuer: issuer.clone(),
            schema_id,
            token: token.clone(),
            balance: 0,
            deadline,
        };
        save(&env, &DataKey::Program(id), &program);
        ProgramCreated {
            id,
            sponsor,
            issuer,
            schema_id,
            token,
            deadline,
        }
        .publish(&env);
        Ok(id)
    }

    /// Moves `amount` of the program's token from `from` into the program.
    /// Anyone may fund a program before its deadline; refunds go to the
    /// sponsor. Returns the new balance.
    pub fn fund(env: Env, from: Address, id: ProgramId, amount: i128) -> Result<i128, Error> {
        from.require_auth();
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        let mut program = load_program(&env, id)?;
        if env.ledger().timestamp() >= program.deadline {
            return Err(Error::ProgramEnded);
        }

        // Credit what arrived, not what was asked for, in case the token takes a fee.
        let token = TokenClient::new(&env, &program.token);
        let here = env.current_contract_address();
        let before = token.balance(&here);
        token.transfer(&from, &here, &amount);
        let received = token
            .balance(&here)
            .checked_sub(before)
            .filter(|n| *n > 0)
            .ok_or(Error::InvalidAmount)?;

        program.balance = program
            .balance
            .checked_add(received)
            .ok_or(Error::InvalidAmount)?;
        save(&env, &DataKey::Program(id), &program);
        Funded {
            id,
            from,
            amount: received,
        }
        .publish(&env);
        Ok(program.balance)
    }

    /// Pays `recipient` the amount certified for them in batch `attestation_id`.
    ///
    /// `recipient` must authorize the call. `period`, `amount` and
    /// `certificate_hash` must match the issued [`Entitlement`] exactly, and
    /// `proof` lists the sibling hashes from the leaf to the batch root.
    ///
    /// For a Stellar asset, a missing trustline is created in the same
    /// transaction, if the account holds enough XLM for its reserve.
    #[allow(clippy::too_many_arguments)]
    pub fn claim(
        env: Env,
        recipient: Address,
        id: ProgramId,
        attestation_id: AttestationId,
        period: u32,
        amount: i128,
        certificate_hash: BytesN<32>,
        proof: Vec<BytesN<32>>,
    ) -> Result<(), Error> {
        recipient.require_auth();
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        let mut program = load_program(&env, id)?;
        if env.ledger().timestamp() >= program.deadline {
            return Err(Error::ProgramEnded);
        }
        let claimed = DataKey::Claimed(id, recipient.clone(), period);
        if env.storage().persistent().has(&claimed) {
            return Err(Error::AlreadyClaimed);
        }

        let leaf = Self::entitlement_leaf(
            env.clone(),
            id,
            recipient.clone(),
            period,
            amount,
            certificate_hash,
        );
        check_certificate(&env, &program, attestation_id, &leaf, &proof)?;

        program.balance = program
            .balance
            .checked_sub(amount)
            .filter(|rest| *rest >= 0)
            .ok_or(Error::InsufficientFunds)?;
        // Record the claim before paying.
        save(&env, &DataKey::Program(id), &program);
        save(&env, &claimed, &amount);
        pay(&env, &program.token, &recipient, amount)?;
        Claimed {
            id,
            recipient,
            period,
            amount,
            attestation_id,
        }
        .publish(&env);
        Ok(())
    }

    /// Returns everything left in the program to its sponsor once the deadline
    /// has passed. Anyone may call it, since the money can only go to the
    /// sponsor. Returns the amount.
    pub fn refund(env: Env, id: ProgramId) -> Result<i128, Error> {
        let mut program = load_program(&env, id)?;
        if env.ledger().timestamp() < program.deadline {
            return Err(Error::ProgramActive);
        }
        let amount = program.balance;
        if amount == 0 {
            return Err(Error::NothingToRefund);
        }
        program.balance = 0;
        save(&env, &DataKey::Program(id), &program);
        if !matches!(
            TokenClient::new(&env, &program.token).try_transfer(
                &env.current_contract_address(),
                &program.sponsor,
                &amount,
            ),
            Ok(Ok(()))
        ) {
            return Err(Error::TransferFailed);
        }
        Refunded {
            id,
            sponsor: program.sponsor,
            amount,
        }
        .publish(&env);
        Ok(amount)
    }

    /// Returns a program, or `ProgramNotFound`.
    pub fn get_program(env: Env, id: ProgramId) -> Result<Program, Error> {
        load_program(&env, id)
    }

    /// The amount already paid to `recipient` for `period`, if any.
    pub fn claimed_amount(
        env: Env,
        id: ProgramId,
        recipient: Address,
        period: u32,
    ) -> Option<i128> {
        env.storage()
            .persistent()
            .get(&DataKey::Claimed(id, recipient, period))
    }

    /// The exact leaf bytes an issuer must put in a batch for this entitlement.
    pub fn entitlement_leaf(
        env: Env,
        id: ProgramId,
        recipient: Address,
        period: u32,
        amount: i128,
        certificate_hash: BytesN<32>,
    ) -> Bytes {
        Entitlement {
            payouts: env.current_contract_address(),
            program_id: id,
            recipient,
            period,
            amount,
            certificate_hash,
        }
        .to_xdr(&env)
    }
}

fn registry(env: &Env) -> Result<RegistryClient<'_>, Error> {
    Ok(RegistryClient::new(env, &Payouts::registry(env.clone())?))
}

/// Checks that the batch comes from the program's issuer and schema, contains
/// `leaf`, and that neither the batch nor the leaf is revoked or expired.
fn check_certificate(
    env: &Env,
    program: &Program,
    attestation_id: AttestationId,
    leaf: &Bytes,
    proof: &Vec<BytesN<32>>,
) -> Result<(), Error> {
    if proof.len() > MAX_PROOF_LEN {
        return Err(Error::InvalidProof);
    }
    let registry = registry(env)?;
    let attestation = match registry.try_get(&attestation_id) {
        Ok(Ok(attestation)) => attestation,
        Err(Ok(RegistryError::AttestationNotFound)) => return Err(Error::AttestationNotFound),
        _ => return Err(Error::RegistryFailed),
    };
    if attestation.issuer != program.issuer || attestation.schema_id != program.schema_id {
        return Err(Error::UntrustedCertificate);
    }
    match registry.try_verify_inclusion(&attestation_id, leaf, proof) {
        Ok(Ok(true)) => Ok(()),
        Ok(Ok(false)) => Err(Error::CertificateNotValid),
        Err(Ok(RegistryError::InvalidProof)) => Err(Error::InvalidProof),
        _ => Err(Error::RegistryFailed),
    }
}

/// Transfers to `recipient`, first creating the trustline if one is needed.
fn pay(env: &Env, token: &Address, recipient: &Address, amount: i128) -> Result<(), Error> {
    // `trust` exists only on Stellar Asset Contracts (Protocol 26), and it does
    // nothing for contract addresses or existing trustlines. A failure here is
    // not final: other SEP-41 tokens have no `trust`, and need none. If the
    // trustline really was needed, the transfer below fails.
    let _ = StellarAssetClient::new(env, token).try_trust(recipient);
    match TokenClient::new(env, token).try_transfer(
        &env.current_contract_address(),
        recipient,
        &amount,
    ) {
        Ok(Ok(())) => Ok(()),
        _ => Err(Error::TransferFailed),
    }
}

fn next_program_id(env: &Env) -> ProgramId {
    let storage = env.storage().instance();
    let id = storage
        .get::<_, u64>(&DataKey::ProgramCount)
        .unwrap_or(0)
        .saturating_add(1);
    storage.set(&DataKey::ProgramCount, &id);
    storage.extend_ttl(TTL_THRESHOLD, DEFAULT_TTL_LEDGERS);
    id
}

fn load_program(env: &Env, id: ProgramId) -> Result<Program, Error> {
    env.storage()
        .persistent()
        .get(&DataKey::Program(id))
        .ok_or(Error::ProgramNotFound)
}

fn save<V: soroban_sdk::IntoVal<Env, soroban_sdk::Val>>(env: &Env, key: &DataKey, value: &V) {
    let storage = env.storage().persistent();
    storage.set(key, value);
    storage.extend_ttl(key, TTL_THRESHOLD, DEFAULT_TTL_LEDGERS);
}

#[cfg(test)]
mod test;
