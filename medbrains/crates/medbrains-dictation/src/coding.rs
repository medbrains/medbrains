//! Diagnosis codes for a dictated draft come from the terminology, never from
//! the model (MB-219).
//!
//! Models writing ICD codes as free text get about a third right (NEJM AI,
//! 2024). So the model says the diagnosis in words, the diagnosis picker's
//! search finds real codes, and the model may only order those.

use std::fmt::Write as _;
use std::time::Duration;

use axum::Json;
use axum::extract::{Extension, Query, State};
use medbrains_core::ai_redact::{Redacted, Redactor};
use medbrains_core::diagnosis_coding::DiagnosisCoding;
use medbrains_kernel::Claims;
pub use medbrains_platform::terminology::TerminologySearchResult as Candidate;
use medbrains_platform::terminology::{TerminologySearchQuery, search_terminology};
use medbrains_server_core::state::AppState;
use medbrains_server_services::llm;
use medbrains_terminology::icd10::http::get_diagnosis_coding;
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use tokio::time::Instant;

use crate::settings::DictationConfig;
use crate::structure::local_model;

/// Codes per diagnosis and system: fetched, ranked and shown.
const MAX_CANDIDATES: i64 = 3;
/// Every lookup for one draft shares this budget; what is left is unavailable.
const LOOKUP_BUDGET: Duration = Duration::from_secs(30);
const RANK_TIMEOUT: Duration = Duration::from_secs(30);

const RANK_PREAMBLE: &str = "You help a doctor code the diagnoses they dictated. Each \
diagnosis comes with candidate codes from the hospital's terminology. List the candidate codes \
that fit what was said, best first for each diagnosis, copied exactly. Never write a code that \
is not in a list.";

/// What the code search gave for one diagnosis.
#[derive(Debug, Clone)]
pub enum Codes {
    /// Real codes, possibly none: no match.
    Found(Vec<Candidate>),
    /// The search failed or ran out of time: never shown as "no match".
    Unavailable,
}

/// The model's ordering. Field docs are the model's instructions.
#[derive(Debug, Default, Deserialize, Serialize, JsonSchema)]
pub struct ModelRanking {
    /// The candidate codes that fit what was said, best first for each
    /// diagnosis, copied exactly from the lists.
    #[serde(default)]
    pub codes: Vec<String>,
}

/// Search each phrase (as redacted for the model) in the systems the hospital
/// codes in, through the picker's own reads and permission checks, within
/// [`LOOKUP_BUDGET`].
pub async fn look_up(state: &AppState, claims: &Claims, phrases: &[&str]) -> Vec<Codes> {
    let (st, cl) = (State(state.clone()), Extension(claims.clone()));
    let systems: &[&str] = match get_diagnosis_coding(st, cl).await.map(|Json(s)| s.mode) {
        Ok(DiagnosisCoding::Icd11) => &["icd11"],
        Ok(DiagnosisCoding::Icd10) => &["icd10"],
        Ok(DiagnosisCoding::Both) => &["icd11", "icd10"],
        Err(e) => {
            tracing::warn!(error = %e, "dictation could not read the diagnosis coding switch");
            return vec![Codes::Unavailable; phrases.len()];
        }
    };
    let deadline = Instant::now() + LOOKUP_BUDGET;
    let mut out = Vec::with_capacity(phrases.len());
    for phrase in phrases {
        let (mut found, mut failed) = (Vec::new(), false);
        for system in systems.iter().filter(|_| !phrase.is_empty()) {
            let query = TerminologySearchQuery {
                system: (*system).to_owned(),
                q: (*phrase).to_owned(),
                limit: Some(MAX_CANDIDATES),
                semantic_tag: None,
            };
            let search = search_terminology(
                State(state.clone()),
                Extension(claims.clone()),
                Query(query),
            );
            match tokio::time::timeout_at(deadline, search).await {
                Ok(Ok(Json(rows))) => {
                    found.extend(rows.into_iter().filter(|r| r.active));
                }
                Ok(Err(e)) => {
                    tracing::warn!(error = %e, system, "dictation code search failed");
                    failed = true;
                }
                Err(_) => failed = true,
            }
        }
        // Some real codes are worth showing; none after a failure is an outage.
        let outage = failed && found.is_empty();
        out.push(if outage {
            Codes::Unavailable
        } else {
            Codes::Found(found)
        });
    }
    out
}

/// Ask the local model to order the candidates; `None` when there is nothing
/// to order or the call fails, so the search's order stands.
pub async fn rank(
    config: &DictationConfig,
    redactor: &mut Redactor,
    phrases: &[&str],
    found: &[Codes],
) -> Option<ModelRanking> {
    let mut text = String::new();
    for (i, (phrase, codes)) in phrases.iter().zip(found).enumerate() {
        if let Codes::Found(list) = codes
            && list.len() > 1
        {
            let _ = writeln!(text, "Diagnosis {}: {phrase}", i + 1);
            for c in list {
                let _ = writeln!(text, "- {} {}", c.code, c.display);
            }
        }
    }
    let prompt = (!text.is_empty()).then(|| redactor.redact(&text).ok())??;
    if prompt.is_withheld() {
        return None;
    }
    let (model, preamble) = (local_model(config), Redacted::fixed(RANK_PREAMBLE));
    let call = llm::extract_with::<ModelRanking>(&model, &preamble, &prompt);
    tokio::time::timeout(RANK_TIMEOUT, call).await.ok()?.ok()
}

/// Each diagnosis's candidates in the model's order, then the rest in the
/// search's order. A code the model wrote that is not that diagnosis's
/// candidate is discarded: what is shown is always real.
#[must_use]
pub fn choose(found: Vec<Codes>, ranking: Option<&ModelRanking>) -> Vec<Codes> {
    let ranked = ranking.map_or(&[][..], |r| &r.codes);
    let choose_one = |codes: Codes| {
        let Codes::Found(mut rest) = codes else {
            return Codes::Unavailable;
        };
        let mut ordered = Vec::with_capacity(rest.len());
        for code in ranked.iter().map(|c| c.trim()) {
            if let Some(at) = rest.iter().position(|c| c.code.eq_ignore_ascii_case(code)) {
                ordered.push(rest.remove(at));
            }
        }
        ordered.extend(rest);
        Codes::Found(ordered)
    };
    found.into_iter().map(choose_one).collect()
}

/// A search row for tests.
#[cfg(test)]
pub(crate) fn candidate(code: &str) -> Candidate {
    Candidate {
        system: "icd10".to_owned(),
        code: code.to_owned(),
        display: format!("title of {code}"),
        semantic_tag: None,
        source: "test".to_owned(),
        source_url: None,
        source_version: None,
        active: true,
        provider_mode: "hospital_catalogue".to_owned(),
        corpus_entry_id: None,
    }
}

#[cfg(test)]
mod tests {
    use super::{Codes, ModelRanking, candidate, choose};

    fn found(codes: &[&str]) -> Codes {
        Codes::Found(codes.iter().map(|c| candidate(c)).collect())
    }

    /// The codes shown per diagnosis; `None` = unavailable.
    fn shown(chosen: &[Codes]) -> Vec<Option<Vec<&str>>> {
        let mut out = Vec::new();
        for c in chosen {
            out.push(match c {
                Codes::Found(list) => Some(list.iter().map(|r| r.code.as_str()).collect()),
                Codes::Unavailable => None,
            });
        }
        out
    }

    #[test]
    fn an_invented_code_is_discarded_and_never_shown() {
        let codes = ["J02.99", "Z99.9", "j02.0", "J45.0"]
            .map(String::from)
            .into();
        let ranking = ModelRanking { codes };
        let chosen = choose(vec![found(&["J02.9", "J02.0", "J02.8"])], Some(&ranking));
        assert_eq!(shown(&chosen), [Some(vec!["J02.0", "J02.9", "J02.8"])]);
    }

    #[test]
    fn without_a_usable_ranking_the_search_order_stands() {
        let all = || vec![found(&["J02.9", "J02.0"]), Codes::Unavailable, found(&[])];
        let expected = [Some(vec!["J02.9", "J02.0"]), None, Some(vec![])];
        assert_eq!(shown(&choose(all(), None)), expected);
        assert_eq!(
            shown(&choose(all(), Some(&ModelRanking::default()))),
            expected
        );
    }
}
