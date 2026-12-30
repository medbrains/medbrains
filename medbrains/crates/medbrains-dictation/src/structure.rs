//! From transcript to draft: the transcript goes through the AI layer's
//! redaction to the hospital's local model, which fills [`ModelDraft`]; the
//! answer is re-hydrated and laid out in the consultation note's own sections
//! (subjective, objective, assessment, plan). A draft only — the doctor
//! decides every line of it.

use std::time::Duration;

use medbrains_core::ai_redact::{Redacted, Redactor};
use medbrains_server_services::llm::{self, AiConfig};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

use crate::coding::Codes;
use crate::settings::DictationConfig;

/// A local model drafting a ten-minute consultation; beyond this the doctor
/// is better served typing.
const LLM_TIMEOUT: Duration = Duration::from_secs(90);
const MAX_TEXT_CHARS: usize = 4000;
pub const MAX_DIAGNOSES: usize = 10;
const MAX_MEDICINES: usize = 20;

const PREAMBLE: &str = "You turn an outpatient doctor-patient consultation or dictation into a \
concise medical-English SOAP draft note for the doctor to review. The transcript may be in English, \
Tamil, Hindi, Telugu, Kannada, Malayalam, Marathi, Bengali, Gujarati, Punjabi, or mixed Tanglish/Hinglish \
with speaker turns (Speaker 1 / Speaker 2). Translate clinical content accurately into clear medical English. \
Use ONLY facts spoken in the transcript: never invent a symptom, finding, diagnosis, medicine or dose. \
Leave any field empty when it was not mentioned. Keep placeholders such as [PATIENT_1] unchanged. \
List each medicine the doctor prescribed or advised, with dose, frequency, duration and route as spoken. \
Write each diagnosis in words only, never a code: codes are looked up separately.";

/// What the model fills. Field docs are the model's instructions.
#[derive(Debug, Default, Deserialize, Serialize, JsonSchema)]
pub struct ModelDraft {
    /// The presenting complaint, as dictated. Empty if not said.
    #[serde(default)]
    pub complaint: String,
    /// History of the present illness and relevant past history, as dictated.
    #[serde(default)]
    pub history: String,
    /// Examination findings, as dictated.
    #[serde(default)]
    pub examination: String,
    /// The doctor's diagnoses or impressions, as dictated.
    #[serde(default)]
    pub diagnoses: Vec<ModelDiagnosis>,
    /// Advice, investigations and follow-up, as dictated (not the medicines).
    #[serde(default)]
    pub plan: String,
    /// Each medicine the doctor said to give.
    #[serde(default)]
    pub medicines: Vec<ModelMedicine>,
}

/// One diagnosis the doctor said, in words. No code: the model's codes are
/// unreliable, so codes come from the terminology ([`crate::coding`]).
#[derive(Debug, Default, Deserialize, Serialize, JsonSchema)]
pub struct ModelDiagnosis {
    pub description: String,
}

/// One medicine the doctor said to give.
#[derive(Debug, Default, Clone, PartialEq, Eq, Deserialize, Serialize, JsonSchema)]
pub struct ModelMedicine {
    pub name: String,
    #[serde(default)]
    pub dose: String,
    #[serde(default)]
    pub frequency: String,
    #[serde(default)]
    pub duration: String,
    #[serde(default)]
    pub route: String,
}

/// The draft the doctor reviews, stored on the session.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize, Serialize)]
pub struct Draft {
    pub sections: Vec<DraftSection>,
    pub medicines: Vec<ModelMedicine>,
}

/// One section of the consultation note, as the model suggests it.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Serialize)]
pub struct DraftSection {
    pub code: String,
    pub title: String,
    pub text: String,
}

impl Draft {
    /// Nothing was drafted: shown as a failure, never as an empty note.
    #[must_use]
    pub const fn is_empty(&self) -> bool {
        self.sections.is_empty() && self.medicines.is_empty()
    }
}

/// Why no draft came back.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LlmFailure {
    Unreachable,
    Timeout,
    /// The transcript could not be made safe to send; nothing was sent.
    Unsafe,
    /// The model answered with nothing in it.
    Empty,
}

impl LlmFailure {
    /// The class stored on the session.
    #[must_use]
    pub const fn class(self) -> &'static str {
        match self {
            Self::Unreachable => "llm_unreachable",
            Self::Timeout => "llm_timeout",
            Self::Unsafe => "llm_unsafe",
            Self::Empty => "llm_empty",
        }
    }
}

/// Selects the dictation structuring model: Mumbai Bedrock via `rig` when
/// `MEDBRAINS_DICTATION_PROVIDER=bedrock` is configured on cloud servers,
/// otherwise the hospital's local Ollama model.
#[must_use]
pub fn local_model(config: &DictationConfig) -> AiConfig {
    let provider_env = std::env::var("MEDBRAINS_DICTATION_PROVIDER").ok();
    if matches!(provider_env.as_deref(), Some("bedrock" | "aws_transcribe"))
        && let Ok(api_key) = std::env::var("BEDROCK_API_KEY")
        && !api_key.trim().is_empty()
    {
        let model = std::env::var("AI_MODEL")
            .ok()
            .filter(|m| !m.trim().is_empty())
            .unwrap_or_else(|| "openai.gpt-oss-120b-1:0".to_owned());
        return AiConfig {
            provider: "bedrock".to_owned(),
            model,
            api_key: api_key.trim().to_owned(),
            enabled: true,
            typed_actions: false,
            base_url: None,
        };
    }
    AiConfig {
        provider: "ollama".to_owned(),
        model: config.llm_model.clone(),
        api_key: String::new(),
        enabled: true,
        typed_actions: false,
        base_url: Some(config.llm_url.clone()),
    }
}

/// Redact, ask the local model (bounded by [`LLM_TIMEOUT`]); [`lay_out`]
/// re-hydrates. `redactor` knows this patient's identifiers.
///
/// # Errors
/// An [`LlmFailure`] class; the transcript stays with the doctor either way.
pub async fn ask_model(
    config: &DictationConfig,
    redactor: &mut Redactor,
    transcript: &str,
) -> Result<ModelDraft, LlmFailure> {
    let prompt = redactor
        .redact(transcript)
        .map_err(|_| LlmFailure::Unsafe)?;
    let (model, preamble) = (local_model(config), Redacted::fixed(PREAMBLE));
    let call = llm::extract_with::<ModelDraft>(&model, &preamble, &prompt);
    tokio::time::timeout(LLM_TIMEOUT, call)
        .await
        .map_err(|_| LlmFailure::Timeout)?
        .map_err(|err| {
            tracing::warn!(%err, "dictation: structuring model failed");
            LlmFailure::Unreachable
        })
}

/// The model's fields as the consultation note's sections, each re-hydrated
/// and bounded; empty ones are left out rather than offered blank. `codes[i]`
/// are the terminology's codes for diagnosis `i`.
pub fn lay_out(answer: ModelDraft, codes: &[Codes], rehydrate: impl Fn(&str) -> String) -> Draft {
    let clean = |text: &str| bounded(&rehydrate(text.trim()));
    let subjective = [
        ("Complaint", &answer.complaint),
        ("History", &answer.history),
    ]
    .iter()
    .map(|(label, text)| (label, clean(text)))
    .filter(|(_, text)| !text.is_empty())
    .map(|(label, text)| format!("{label}: {text}"))
    .collect::<Vec<_>>()
    .join("\n\n");
    let assessment = answer
        .diagnoses
        .iter()
        .take(MAX_DIAGNOSES)
        .zip(codes.iter().map(Some).chain(std::iter::repeat(None)))
        .map(|(d, codes)| (clean(&d.description), codes))
        .filter(|(description, _)| !description.is_empty())
        .map(|(description, codes)| assessment_line(description, codes))
        .collect::<Vec<_>>()
        .join("\n");
    let sections = [
        ("subjective", "Subjective", subjective),
        ("objective", "Objective", clean(&answer.examination)),
        ("assessment", "Assessment", assessment),
        ("plan", "Plan", clean(&answer.plan)),
    ]
    .into_iter()
    .filter(|(_, _, text)| !text.is_empty())
    .map(|(code, title, text)| DraftSection {
        code: code.to_owned(),
        title: title.to_owned(),
        text,
    })
    .collect();
    let medicines = answer
        .medicines
        .into_iter()
        .take(MAX_MEDICINES)
        .map(|m| ModelMedicine {
            name: clean(&m.name),
            dose: clean(&m.dose),
            frequency: clean(&m.frequency),
            duration: clean(&m.duration),
            route: clean(&m.route),
        })
        .filter(|m| !m.name.is_empty())
        .collect();
    Draft {
        sections,
        medicines,
    }
}

/// At most [`MAX_TEXT_CHARS`], cut on a character boundary.
fn bounded(text: &str) -> String {
    text.chars().take(MAX_TEXT_CHARS).collect()
}

/// A diagnosis with the real codes found for it, to verify; an outage is
/// said, never shown as "no code".
fn assessment_line(description: String, codes: Option<&Codes>) -> String {
    match codes {
        Some(Codes::Found(list)) if !list.is_empty() => {
            let label = |c: &crate::coding::Candidate| {
                format!(
                    "{} {} {}",
                    c.system.replace("icd", "ICD-"),
                    c.code,
                    c.display
                )
            };
            let labels: Vec<String> = list.iter().map(label).collect();
            format!(
                "{description} (suggested codes, verify: {})",
                labels.join("; ")
            )
        }
        Some(Codes::Unavailable) => {
            format!("{description} (code search unavailable; code it in the diagnosis picker)")
        }
        _ => description,
    }
}

#[cfg(test)]
mod tests {
    use super::{ModelDiagnosis, ModelDraft, ModelMedicine, lay_out};
    use crate::coding::{Codes, candidate};

    #[test]
    fn sections_follow_the_consultation_note() {
        let draft = lay_out(
            ModelDraft {
                complaint: "Fever for three days".to_owned(),
                history: String::new(),
                examination: "Throat congested".to_owned(),
                diagnoses: ["Acute pharyngitis", "Fever", "Cough"]
                    .map(|d| ModelDiagnosis {
                        description: d.to_owned(),
                    })
                    .into(),
                plan: "Review in five days".to_owned(),
                medicines: vec![ModelMedicine {
                    name: "Paracetamol".to_owned(),
                    dose: "500 mg".to_owned(),
                    ..ModelMedicine::default()
                }],
            },
            &[Codes::Found(vec![candidate("J02.9")]), Codes::Unavailable],
            str::to_owned,
        );
        let codes: Vec<&str> = draft.sections.iter().map(|s| s.code.as_str()).collect();
        assert_eq!(codes, ["subjective", "objective", "assessment", "plan"]);
        assert_eq!(draft.sections[0].text, "Complaint: Fever for three days");
        assert_eq!(
            draft.sections[2].text,
            "Acute pharyngitis (suggested codes, verify: ICD-10 J02.9 title of J02.9)\n\
             Fever (code search unavailable; code it in the diagnosis picker)\nCough"
        );
        assert_eq!(draft.medicines.len(), 1);
    }

    #[test]
    fn nothing_said_is_an_empty_draft_not_blank_sections() {
        let draft = lay_out(ModelDraft::default(), &[], str::to_owned);
        assert!(draft.is_empty());
    }

    #[test]
    fn placeholders_are_rehydrated() {
        let draft = lay_out(
            ModelDraft {
                complaint: "[PATIENT_1] has a cough".to_owned(),
                ..ModelDraft::default()
            },
            &[],
            |t| t.replace("[PATIENT_1]", "Ravi"),
        );
        assert_eq!(draft.sections[0].text, "Complaint: Ravi has a cough");
    }
}
