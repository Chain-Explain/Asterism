use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::Error;

pub const ROUND_CREATED: &str = "round_created";
pub const CONTRIBUTION_MADE: &str = "contribution_made";

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Serialize)]
pub struct RoundSummary {
    pub round_id: String,
    pub contract_id: String,
    pub name: String,
    pub starts_at: String,
    pub ends_at: String,
    pub matching_pool: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Serialize)]
pub struct ContributionRecord {
    pub round_id: String,
    pub contributor: String,
    pub amount: String,
    pub tx_hash: String,
    pub ledger: String,
}

fn topic(topics: &[Value], index: usize) -> Result<String, Error> {
    topics
        .get(index)
        .and_then(Value::as_str)
        .map(str::to_owned)
        .ok_or_else(|| Error::InvalidRequest(format!("missing event topic at index {index}")))
}

fn field<'a>(data: &'a Value, name: &str) -> Result<&'a Value, Error> {
    data.get(name)
        .ok_or_else(|| Error::InvalidRequest(format!("missing round event field {name}")))
}

fn text(value: &Value) -> Result<String, Error> {
    match value {
        Value::String(s) => Ok(s.clone()),
        Value::Number(n) => Ok(n.to_string()),
        _ => Err(Error::InvalidRequest(
            "round event field is not a scalar".to_string(),
        )),
    }
}

pub fn decode_round_created(topics: &[Value], data: &Value) -> Result<RoundSummary, Error> {
    if topic(topics, 0)? != ROUND_CREATED {
        return Err(Error::InvalidRequest(
            "event is not round_created".to_string(),
        ));
    }
    Ok(RoundSummary {
        round_id: text(field(data, "round_id")?)?,
        contract_id: text(field(data, "contract_id")?)?,
        name: text(field(data, "name")?)?,
        starts_at: text(field(data, "starts_at")?)?,
        ends_at: text(field(data, "ends_at")?)?,
        matching_pool: text(field(data, "matching_pool")?)?,
    })
}

pub fn decode_contribution(
    topics: &[Value],
    data: &Value,
    tx_hash: &str,
    ledger: i64,
) -> Result<ContributionRecord, Error> {
    if topic(topics, 0)? != CONTRIBUTION_MADE {
        return Err(Error::InvalidRequest(
            "event is not contribution_made".to_string(),
        ));
    }
    Ok(ContributionRecord {
        round_id: text(field(data, "round_id")?)?,
        contributor: text(field(data, "contributor")?)?,
        amount: text(field(data, "amount")?)?,
        tx_hash: tx_hash.to_owned(),
        ledger: ledger.to_string(),
    })
}
