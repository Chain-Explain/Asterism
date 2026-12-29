use super::*;
use attestation_registry::{AttestationRegistry, AttestationRegistryClient};
use soroban_sdk::{
    testutils::{Address as _, IssuerFlags, Ledger, StellarAssetContract},
    String,
};

extern crate std;
use std::vec::Vec as StdVec;

const NOW: u64 = 1_000;
const DEADLINE: u64 = 10_000;

struct Setup<'a> {
    env: Env,
    registry: AttestationRegistryClient<'a>,
    payouts: PayoutsClient<'a>,
    asset: StellarAssetContract,
    token: TokenClient<'a>,
    sponsor: Address,
    issuer: Address,
    schema: SchemaId,
}

fn setup<'a>() -> Setup<'a> {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(NOW);
    let registry = AttestationRegistryClient::new(&env, &env.register(AttestationRegistry, ()));
    let payouts = PayoutsClient::new(&env, &env.register(Payouts, (registry.address.clone(),)));
    let asset = env.register_stellar_asset_contract_v2(Address::generate(&env));
    let token = TokenClient::new(&env, &asset.address());
    let sponsor = Address::generate(&env);
    let issuer = Address::generate(&env);
    StellarAssetClient::new(&env, &asset.address()).mint(&sponsor, &1_000_000);
    let schema = register_schema(&env, &registry, &issuer, true);
    Setup {
        env,
        registry,
        payouts,
        asset,
        token,
        sponsor,
        issuer,
        schema,
    }
}

fn register_schema(
    env: &Env,
    registry: &AttestationRegistryClient,
    creator: &Address,
    revocable: bool,
) -> SchemaId {
    registry.register_schema(
        creator,
        &String::from_str(env, "stipend"),
        &1,
        &BytesN::from_array(env, &[1; 32]),
        &revocable,
    )
}

/// An issued certificate and everything its holder needs to claim.
#[derive(Clone)]
struct Cert {
    recipient: Address,
    period: u32,
    amount: i128,
    hash: BytesN<32>,
    batch: AttestationId,
    leaf_hash: BytesN<32>,
    proof: Vec<BytesN<32>>,
}

impl<'a> Setup<'a> {
    fn program(&self, funds: i128) -> ProgramId {
        let id = self.payouts.create_program(
            &self.sponsor,
            &self.issuer,
            &self.schema,
            &self.token.address,
            &DEADLINE,
        );
        if funds > 0 {
            self.payouts.fund(&self.sponsor, &id, &funds);
        }
        id
    }

    fn sha(&self, prefix: u8, parts: &[&Bytes]) -> BytesN<32> {
        let mut data = Bytes::from_array(&self.env, &[prefix]);
        for p in parts {
            data.append(p);
        }
        self.env.crypto().sha256(&data).to_bytes()
    }

    /// Issues one batch certifying `(recipient, amount)` pairs for `period`.
    fn certify(&self, program: ProgramId, period: u32, who: &[(Address, i128)]) -> StdVec<Cert> {
        self.certify_as(&self.issuer, self.schema, None, program, period, who)
    }

    fn certify_as(
        &self,
        issuer: &Address,
        schema: SchemaId,
        expires_at: Option<u64>,
        program: ProgramId,
        period: u32,
        who: &[(Address, i128)],
    ) -> StdVec<Cert> {
        let mut certs: StdVec<Cert> = who
            .iter()
            .enumerate()
            .map(|(i, (recipient, amount))| {
                let hash = BytesN::from_array(&self.env, &[i as u8; 32]);
                let leaf = self
                    .payouts
                    .entitlement_leaf(&program, recipient, &period, amount, &hash);
                Cert {
                    recipient: recipient.clone(),
                    period,
                    amount: *amount,
                    hash,
                    batch: 0,
                    leaf_hash: self.sha(0, &[&leaf]),
                    proof: Vec::new(&self.env),
                }
            })
            .collect();
        // The registry's tree: sorted pairs, an unpaired node is carried up.
        let mut level: StdVec<BytesN<32>> = certs.iter().map(|c| c.leaf_hash.clone()).collect();
        let mut depth = 0;
        while level.len() > 1 {
            for (i, cert) in certs.iter_mut().enumerate() {
                if let Some(sibling) = level.get((i >> depth) ^ 1) {
                    cert.proof.push_back(sibling.clone());
                }
            }
            level = level
                .chunks(2)
                .map(|pair| match pair {
                    [a, b] => {
                        let (l, r) = if a <= b { (a, b) } else { (b, a) };
                        self.sha(1, &[&l.clone().into(), &r.clone().into()])
                    }
                    _ => pair[0].clone(),
                })
                .collect();
            depth += 1;
        }
        let batch = self
            .registry
            .issue_batch(issuer, &schema, &level[0], &expires_at);
        for cert in certs.iter_mut() {
            cert.batch = batch;
        }
        certs
    }

    fn claim(&self, program: ProgramId, c: &Cert) -> Result<(), Error> {
        self.claim_as(&c.recipient, program, c)
    }

    fn claim_as(&self, who: &Address, program: ProgramId, c: &Cert) -> Result<(), Error> {
        match self.payouts.try_claim(
            who, &program, &c.batch, &c.period, &c.amount, &c.hash, &c.proof,
        ) {
            Ok(Ok(())) => Ok(()),
            Err(Ok(e)) => Err(e),
            other => panic!("unexpected host error: {other:?}"),
        }
    }

    fn people(&self, n: usize, amount: i128) -> StdVec<(Address, i128)> {
        (0..n)
            .map(|_| (Address::generate(&self.env), amount))
            .collect()
    }
}

// create_program

#[test]
fn create_program_stores_an_unfunded_program() {
    let s = setup();
    let id = s.program(0);
    assert_eq!(id, 1);
    assert_eq!(
        s.payouts.get_program(&id),
        Program {
            sponsor: s.sponsor.clone(),
            issuer: s.issuer.clone(),
            schema_id: s.schema,
            token: s.token.address.clone(),
            balance: 0,
            deadline: DEADLINE,
        }
    );
    assert_eq!(s.program(0), 2);
    assert_eq!(s.payouts.registry(), s.registry.address);
}

#[test]
fn create_program_rejects_bad_schema_and_deadline() {
    let s = setup();
    let create = |schema: u64, deadline: u64| {
        s.payouts
            .try_create_program(&s.sponsor, &s.issuer, &schema, &s.token.address, &deadline)
    };
    assert_eq!(create(99, DEADLINE), Err(Ok(Error::SchemaNotFound)));
    let fixed = register_schema(&s.env, &s.registry, &s.issuer, false);
    assert_eq!(create(fixed, DEADLINE), Err(Ok(Error::SchemaNotRevocable)));
    assert_eq!(create(s.schema, NOW), Err(Ok(Error::InvalidDeadline)));
    assert_eq!(
        create(s.schema, NOW + MAX_DURATION_SECS + 1),
        Err(Ok(Error::InvalidDeadline))
    );
    assert!(create(s.schema, NOW + MAX_DURATION_SECS).is_ok());
}

// fund

#[test]
fn anyone_can_fund_and_balances_add_up() {
    let s = setup();
    let id = s.program(100);
    let donor = Address::generate(&s.env);
    s.token.transfer(&s.sponsor, &donor, &50);
    assert_eq!(s.payouts.fund(&donor, &id, &50), 150);
    assert_eq!(s.token.balance(&s.payouts.address), 150);
}

#[test]
fn fund_rejects_bad_calls() {
    let s = setup();
    let id = s.program(0);
    for amount in [0, -5] {
        assert_eq!(
            s.payouts.try_fund(&s.sponsor, &id, &amount),
            Err(Ok(Error::InvalidAmount))
        );
    }
    assert_eq!(
        s.payouts.try_fund(&s.sponsor, &9, &5),
        Err(Ok(Error::ProgramNotFound))
    );
    s.env.ledger().set_timestamp(DEADLINE);
    assert_eq!(
        s.payouts.try_fund(&s.sponsor, &id, &5),
        Err(Ok(Error::ProgramEnded))
    );
}

// claim

#[test]
fn every_member_of_a_cohort_claims_their_own_amount() {
    // Sizes cover one leaf, full trees and unpaired nodes.
    for n in [1usize, 2, 3, 5, 8] {
        let s = setup();
        let id = s.program(1_000);
        let who: StdVec<_> = s
            .people(n, 0)
            .into_iter()
            .enumerate()
            .map(|(i, (a, _))| (a, 10 + i as i128))
            .collect();
        for cert in s.certify(id, 1, &who) {
            assert_eq!(s.claim(id, &cert), Ok(()));
            assert_eq!(s.token.balance(&cert.recipient), cert.amount);
            assert_eq!(
                s.payouts.claimed_amount(&id, &cert.recipient, &1),
                Some(cert.amount)
            );
        }
        let paid: i128 = who.iter().map(|(_, a)| a).sum();
        assert_eq!(s.payouts.get_program(&id).balance, 1_000 - paid);
        assert_eq!(s.token.balance(&s.payouts.address), 1_000 - paid);
    }
}

#[test]
fn a_certificate_pays_once_even_if_issued_again() {
    let s = setup();
    let id = s.program(1_000);
    let who = s.people(2, 10);
    let first = s.certify(id, 1, &who);
    let second = s.certify(id, 1, &who);
    assert_eq!(s.claim(id, &first[0]), Ok(()));
    assert_eq!(s.claim(id, &first[0]), Err(Error::AlreadyClaimed));
    assert_eq!(s.claim(id, &second[0]), Err(Error::AlreadyClaimed));
    assert_eq!(s.token.balance(&who[0].0), 10);
}

#[test]
fn each_period_pays_separately() {
    let s = setup();
    let id = s.program(1_000);
    let who = s.people(2, 10);
    for period in 1..=3 {
        assert_eq!(s.claim(id, &s.certify(id, period, &who)[0]), Ok(()));
    }
    assert_eq!(s.token.balance(&who[0].0), 30);
}

#[test]
fn a_revoked_certificate_stops_paying_and_others_still_pay() {
    let s = setup();
    let id = s.program(1_000);
    let certs = s.certify(id, 1, &s.people(3, 10));
    let bad = &certs[1];
    s.registry
        .revoke_leaf(&s.issuer, &bad.batch, &bad.leaf_hash, &bad.proof);
    assert_eq!(s.claim(id, bad), Err(Error::CertificateNotValid));
    assert_eq!(s.token.balance(&bad.recipient), 0);
    assert_eq!(s.claim(id, &certs[0]), Ok(()));
    assert_eq!(s.claim(id, &certs[2]), Ok(()));
}

#[test]
fn a_revoked_or_expired_batch_stops_paying() {
    let s = setup();
    let id = s.program(1_000);
    let who = s.people(2, 10);
    let revoked = s.certify(id, 1, &who);
    s.registry.revoke(&s.issuer, &revoked[0].batch);
    assert_eq!(s.claim(id, &revoked[0]), Err(Error::CertificateNotValid));

    let expiring = s.certify_as(&s.issuer, s.schema, Some(2_000), id, 1, &who);
    s.env.ledger().set_timestamp(2_000);
    assert_eq!(s.claim(id, &expiring[0]), Err(Error::CertificateNotValid));
}

#[test]
fn a_stolen_or_altered_certificate_is_refused() {
    let s = setup();
    let id = s.program(1_000);
    let certs = s.certify(id, 1, &s.people(2, 10));
    let thief = Address::generate(&s.env);
    assert_eq!(s.claim_as(&thief, id, &certs[0]), Err(Error::InvalidProof));

    let mut more = certs[0].clone();
    more.amount = 500;
    assert_eq!(s.claim(id, &more), Err(Error::InvalidProof));
    let mut later = certs[0].clone();
    later.period = 2;
    assert_eq!(s.claim(id, &later), Err(Error::InvalidProof));
    let mut other_cert = certs[0].clone();
    other_cert.hash = BytesN::from_array(&s.env, &[9; 32]);
    assert_eq!(s.claim(id, &other_cert), Err(Error::InvalidProof));
    let mut long = certs[0].clone();
    while long.proof.len() <= MAX_PROOF_LEN {
        long.proof.push_back(certs[0].hash.clone());
    }
    assert_eq!(s.claim(id, &long), Err(Error::InvalidProof));
    let mut negative = certs[0].clone();
    negative.amount = -10;
    assert_eq!(s.claim(id, &negative), Err(Error::InvalidAmount));
}

#[test]
fn a_certificate_works_only_in_its_own_program() {
    let s = setup();
    let first = s.program(1_000);
    let second = s.program(1_000);
    let cert = &s.certify(first, 1, &s.people(2, 10))[0];
    assert_eq!(s.claim(second, cert), Err(Error::InvalidProof));
    assert_eq!(s.claim(first, cert), Ok(()));
}

#[test]
fn only_the_named_issuer_and_schema_are_trusted() {
    let s = setup();
    let id = s.program(1_000);
    let who = s.people(2, 10);
    let mallory = Address::generate(&s.env);
    let forged = s.certify_as(&mallory, s.schema, None, id, 1, &who);
    assert_eq!(s.claim(id, &forged[0]), Err(Error::UntrustedCertificate));

    let other = register_schema(&s.env, &s.registry, &s.issuer, true);
    let wrong = s.certify_as(&s.issuer, other, None, id, 1, &who);
    assert_eq!(s.claim(id, &wrong[0]), Err(Error::UntrustedCertificate));

    let mut missing = forged[0].clone();
    missing.batch = 99;
    assert_eq!(s.claim(id, &missing), Err(Error::AttestationNotFound));
}

#[test]
fn a_program_cannot_spend_another_programs_funds() {
    let s = setup();
    let rich = s.program(1_000);
    let poor = s.program(15);
    let certs = s.certify(poor, 1, &s.people(2, 10));
    assert_eq!(s.claim(poor, &certs[0]), Ok(()));
    assert_eq!(s.claim(poor, &certs[1]), Err(Error::InsufficientFunds));
    // A refused claim changes nothing, so it works after a top-up.
    assert_eq!(s.payouts.get_program(&poor).balance, 5);
    assert_eq!(s.payouts.get_program(&rich).balance, 1_000);
    s.payouts.fund(&s.sponsor, &poor, &5);
    assert_eq!(s.claim(poor, &certs[1]), Ok(()));
}

#[test]
fn a_claim_creates_the_missing_trustline() {
    let s = setup();
    let id = s.program(1_000);
    // The issuer of another asset is a real `G...` account with no trustline.
    let other = s
        .env
        .register_stellar_asset_contract_v2(Address::generate(&s.env));
    let account = other.issuer().address();
    assert!(
        s.token.try_transfer(&s.sponsor, &account, &1).is_err(),
        "the account must start without a trustline"
    );
    let cert = &s.certify(id, 1, &[(account.clone(), 10), (s.sponsor.clone(), 10)])[0];
    assert_eq!(s.claim(id, cert), Ok(()));
    assert_eq!(s.token.balance(&account), 10);
}

#[test]
fn a_failed_transfer_does_not_use_up_the_certificate() {
    let s = setup();
    s.asset.issuer().set_flag(IssuerFlags::RevocableFlag);
    let id = s.program(1_000);
    let cert = &s.certify(id, 1, &s.people(2, 10))[0];
    let admin = StellarAssetClient::new(&s.env, &s.token.address);
    admin.set_authorized(&cert.recipient, &false);
    assert_eq!(s.claim(id, cert), Err(Error::TransferFailed));
    assert_eq!(s.payouts.claimed_amount(&id, &cert.recipient, &1), None);
    assert_eq!(s.payouts.get_program(&id).balance, 1_000);
    admin.set_authorized(&cert.recipient, &true);
    assert_eq!(s.claim(id, cert), Ok(()));
}

#[test]
fn claims_stop_and_refunds_start_at_the_deadline() {
    let s = setup();
    let id = s.program(1_000);
    let certs = s.certify(id, 1, &s.people(2, 10));
    s.env.ledger().set_timestamp(DEADLINE - 1);
    assert_eq!(s.payouts.try_refund(&id), Err(Ok(Error::ProgramActive)));
    assert_eq!(s.claim(id, &certs[0]), Ok(()));

    s.env.ledger().set_timestamp(DEADLINE);
    assert_eq!(s.claim(id, &certs[1]), Err(Error::ProgramEnded));
    let before = s.token.balance(&s.sponsor);
    assert_eq!(s.payouts.refund(&id), 990);
    assert_eq!(s.token.balance(&s.sponsor), before + 990);
    assert_eq!(s.payouts.try_refund(&id), Err(Ok(Error::NothingToRefund)));
}

#[test]
fn unknown_programs_are_reported() {
    let s = setup();
    let missing = Err(Ok(Error::ProgramNotFound));
    assert_eq!(s.payouts.try_get_program(&7), missing);
    assert_eq!(s.payouts.try_refund(&7), Err(Ok(Error::ProgramNotFound)));
}

// authorization

#[test]
fn moving_money_in_or_claiming_requires_authorization() {
    let s = setup();
    let id = s.program(1_000);
    let cert = s.certify(id, 1, &s.people(2, 10))[0].clone();
    s.env.set_auths(&[]);
    assert!(s
        .payouts
        .try_create_program(
            &s.sponsor,
            &s.issuer,
            &s.schema,
            &s.token.address,
            &DEADLINE
        )
        .is_err());
    assert!(s.payouts.try_fund(&s.sponsor, &id, &5).is_err());
    assert!(s
        .payouts
        .try_claim(
            &cert.recipient,
            &id,
            &cert.batch,
            &cert.period,
            &cert.amount,
            &cert.hash,
            &cert.proof
        )
        .is_err());
    assert_eq!(s.payouts.get_program(&id).balance, 1_000);
}
