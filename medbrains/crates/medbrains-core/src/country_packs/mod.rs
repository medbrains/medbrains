//! World-ready country packs, EU compliance overlay, claims traits, and statutory guards.
#[cfg(test)]
mod tests;
use async_trait::async_trait;
use chrono::NaiveDate;
use serde::{Deserialize, Serialize};
use std::sync::LazyLock;
/// Supported healthcare claims exchange standards (`MB-139`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ClaimsStandard {
    Nhcx,
    Nphies,
    Nabidh,
    Malaffi,
    #[allow(non_camel_case_types)]
    X12_837,
    FhirClaims,
}
impl ClaimsStandard {
    /// Builds the capability specification for this claims standard and country.
    pub const fn spec(self, cc: &'static str) -> ClaimsExchangeSpec {
        let protocol = match self {
            Self::Nhcx => "FHIR R4 / HCX JWE",
            Self::Nphies => "FHIR R4 / NPHIES",
            Self::Nabidh => "HL7 v2 / FHIR / DHA NABIDH",
            Self::Malaffi => "HL7 v2 / FHIR / DoH Malaffi",
            Self::X12_837 => "ASC X12 837 / 270 / 278",
            Self::FhirClaims => "FHIR R4 Claim / CoverageEligibility",
        };
        ClaimsExchangeSpec {
            standard: self,
            country_code: cc,
            protocol,
        }
    }
}
/// Declarative capability profile for a country claims exchange adapter (`MB-139`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct ClaimsExchangeSpec {
    pub standard: ClaimsStandard,
    pub country_code: &'static str,
    pub protocol: &'static str,
}
/// National or regional claims-exchange adapter contract (`MB-139`).
#[async_trait]
pub trait ClaimsExchange: Send + Sync + std::fmt::Debug {
    /// Returns the static specification implemented by this adapter.
    fn spec(&self) -> ClaimsExchangeSpec;
    /// Submits a claim envelope and returns the exchange correlation identifier.
    async fn submit_claim(&self, claim_id: &str, amount_minor: i64) -> Result<String, String>;
}
/// Country-level health-ID and claims adapter contract (`MB-139`).
pub trait CountryExchange: Send + Sync + std::fmt::Debug {
    /// ISO 3166-1 alpha-2 country code handled by this adapter.
    fn country_code(&self) -> &'static str;
    /// Claims exchange capability profile for this country.
    fn claims_spec(&self) -> ClaimsExchangeSpec;
    /// Validates a patient health identifier against the country's rules.
    fn validate_health_id(&self, id: &str) -> Result<(), String>;
}
/// Metadata and regulatory defaults for one country pack (`MB-77`, `MB-79..MB-99`, `MB-112`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct CountryPack {
    pub code: &'static str,
    pub name: &'static str,
    pub currency_code: &'static str,
    pub currency_symbol: &'static str,
    pub currency_minor_units: u8,
    pub timezone: &'static str,
    pub primary_language: &'static str,
    pub secondary_languages: Vec<&'static str>,
    pub health_id_system: &'static str,
    pub regulatory_body: &'static str,
    pub privacy_law: &'static str,
    pub claims_standard: ClaimsStandard,
    pub emergency_stabilization_mandate: Option<&'static str>,
}
impl CountryPack {
    /// Returns the EU regulatory overlay when this pack is an EU member state.
    pub fn eu_overlay(&self) -> Option<EuComplianceOverlay> {
        EuComplianceOverlay::for_country(self.code)
    }
    /// Returns the default claims-exchange specification for this country pack.
    pub const fn claims_spec(&self) -> ClaimsExchangeSpec {
        self.claims_standard.spec(self.code)
    }
}
/// Mandatory EU regulatory layer: EHDS, `EEHRxF`, MDR/IVDR, EU AI Act, NIS2 (`MB-111`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct EuComplianceOverlay {
    pub ehds_required: bool,
    pub exchange_format: &'static str,
    pub mdr_ivdr_traceability: bool,
    pub eu_ai_act_high_risk_logging: bool,
    pub nis2_incident_report_hours: u16,
}
impl EuComplianceOverlay {
    /// Resolves the EU compliance overlay for any ISO 3166-1 alpha-2 code.
    pub fn for_country(code: &str) -> Option<Self> {
        is_eu_member_state(code).then_some(Self {
            ehds_required: true,
            exchange_format: "EEHRxF",
            mdr_ivdr_traceability: true,
            eu_ai_act_high_risk_logging: true,
            nis2_incident_report_hours: 24,
        })
    }
}
/// Checks whether an ISO 3166-1 alpha-2 country code is one of the 27 EU member states.
pub fn is_eu_member_state(code: &str) -> bool {
    "AT,BE,BG,CY,CZ,DE,DK,EE,ES,FI,FR,GR,HR,HU,IE,IT,LT,LU,LV,MT,NL,PL,PT,RO,SE,SI,SK"
        .split(',')
        .any(|m| m.eq_ignore_ascii_case(code))
}
/// Immutable registry of built-in country packs (India golden reference + 21 targets).
#[derive(Debug, Clone, Copy, Default)]
pub struct PackRegistry;
impl PackRegistry {
    /// Creates a handle to the compiled-in country pack registry.
    pub const fn new() -> Self {
        Self
    }
    /// Returns every compiled-in country pack.
    pub fn all(&self) -> &'static [CountryPack] {
        &PACKS
    }
    /// Looks up a country pack by ISO 3166-1 alpha-2 code (case-insensitive).
    pub fn get(&self, code: &str) -> Option<&'static CountryPack> {
        PACKS.iter().find(|p| p.code.eq_ignore_ascii_case(code))
    }
}
/// Pre-stabilization emergency deposit guard outcome (`MB-206`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub enum DepositDecision {
    Allowed,
    Blocked(&'static str, &'static str),
    Unknown,
}
/// Unconditionally blocks pre-stabilization deposit demands; fails closed (`Unknown`) if unset.
pub const fn check_deposit_allowed(emg: bool, stab: bool, p: &CountryPack) -> DepositDecision {
    if !(emg && !stab) {
        return DepositDecision::Allowed;
    }
    match p.emergency_stabilization_mandate {
        Some(cite) => DepositDecision::Blocked(p.code, cite),
        None => DepositDecision::Unknown,
    }
}
/// Renewal status of a facility's statutory state licence (`MB-207`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LicenceStatus {
    Valid,
    ExpiringSoon,
    Expired,
}
/// Statutory facility licence renewal rule for an Indian state (`MB-207`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct StateLicenceRule {
    pub code: &'static str,
    pub name: &'static str,
    pub statute: &'static str,
    pub renewal_lead_days: u32,
}
const STATE_ROWS: &[(&str, &str, &str, u32)] = &[
    ("KA", "Karnataka", "KPME Act 2007", 90),
    ("MH", "Maharashtra", "Bombay Nursing Homes Reg Act 1949", 60),
    ("TN", "Tamil Nadu", "TN Clinical Estab Act 1997", 90),
    ("DL", "Delhi", "Delhi Nursing Homes Reg Act 1953", 60),
    ("TS", "Telangana", "Telangana Allopathic PMCE Act 2002", 90),
    ("GJ", "Gujarat", "Gujarat Clinical Estab Act 2021", 60),
    ("KL", "Kerala", "Kerala Clinical Estab Act 2018", 90),
];
/// Looks up the statutory licence renewal rule for an Indian state code.
pub fn state_licence_rule(st: &str) -> Option<StateLicenceRule> {
    let &(code, name, statute, renewal_lead_days) =
        STATE_ROWS.iter().find(|r| r.0.eq_ignore_ascii_case(st))?;
    Some(StateLicenceRule {
        code,
        name,
        statute,
        renewal_lead_days,
    })
}
/// Evaluates whether a licence is valid, within its renewal lead window, or expired.
pub fn evaluate_licence_status(expiry: NaiveDate, today: NaiveDate, lead: u32) -> LicenceStatus {
    match (expiry - today).num_days() {
        d if d < 0 => LicenceStatus::Expired,
        d if d <= i64::from(lead) => LicenceStatus::ExpiringSoon,
        _ => LicenceStatus::Valid,
    }
}
/// Input tariff line for bilingual statutory rate-card display (`MB-208`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RateCardItem {
    pub code: String,
    pub primary_label: String,
    pub local_label: String,
    pub amount_minor: i64,
}
/// Rendered bilingual statutory rate-card row formatted in the pack's currency scale.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct BilingualRateRow {
    pub code: String,
    pub primary_label: String,
    pub local_label: String,
    pub primary_language: &'static str,
    pub local_language: &'static str,
    pub formatted_amount: String,
}
/// Renders statutory rate-card rows with primary and local-language labels and pack currency.
pub fn render_bilingual_rate_card(rows: &[RateCardItem], p: &CountryPack) -> Vec<BilingualRateRow> {
    let loc = p
        .secondary_languages
        .first()
        .map_or(p.primary_language, |s| *s);
    let (sc, sym) = (usize::from(p.currency_minor_units), p.currency_symbol);
    let div = 10_u128.pow(u32::from(p.currency_minor_units));
    rows.iter()
        .map(|i| {
            let sg = if i.amount_minor < 0 { "-" } else { "" };
            let abs = u128::from(i.amount_minor.unsigned_abs());
            let (w, f) = (abs / div, abs % div);
            let formatted_amount = match sc {
                0 => format!("{sg}{sym} {w}"),
                _ => format!("{sg}{sym} {w}.{f:0>sc$}"),
            };
            BilingualRateRow {
                code: i.code.clone(),
                primary_label: i.primary_label.clone(),
                local_label: i.local_label.clone(),
                primary_language: p.primary_language,
                local_language: loc,
                formatted_amount,
            }
        })
        .collect()
}
const PACK_ROWS: &[&str] = &[
    // world-ok: country pack registry
    "IN|India|INR|₹|2|Asia/Kolkata|en|hi,ta,kn,te,ml,gu,mr|ABHA|NMC / NABH / CDSCO|DPDP Act 2023|nhcx|Pt. Parmanand Katara v. Union of India (1989); CEA 2010",
    "AE|United Arab Emirates|AED|AED|2|Asia/Dubai|ar|en|Emirates ID|DHA / DoH / MOHAP|UAE PDPL (45/2021)|nabidh|UAE Federal Law 4/2016 Medical Liability",
    "SA|Saudi Arabia|SAR|SAR|2|Asia/Riyadh|ar|en|National ID / Iqama|MOH / SFDA / CBAHI|KSA PDPL (M/19)|nphies|Saudi Healthcare Professions Law Art. 14",
    "OM|Oman|OMR|OMR|3|Asia/Muscat|ar|en|Oman Civil ID|Oman MOH|Oman PDPL (6/2022)|fhir|Oman Medical Practice Law (75/2019)",
    "QA|Qatar|QAR|QAR|2|Asia/Qatar|ar|en|Qatar ID (QID)|MOPH Qatar / DHP|Qatar PDPPL (13/2016)|fhir|Qatar Law 22/2021 Healthcare Services",
    "BH|Bahrain|BHD|BHD|3|Asia/Bahrain|ar|en|Bahrain CPR|NHRA Bahrain|Bahrain PDPL (30/2018)|fhir|Bahrain NHRA Emergency Care Mandate",
    "KW|Kuwait|KWD|KWD|3|Asia/Kuwait|ar|en|Kuwait Civil ID|Kuwait MOH|Kuwait CITRA Data Privacy|fhir|Kuwait Law 70/2020 Medical Practice",
    "BD|Bangladesh|BDT|BDT|2|Asia/Dhaka|bn|en|Bangladesh NID / Shared Health ID|DGHS / DGDA|Bangladesh Cyber Security Act 2023|fhir|Bangladesh HC Emergency Care Directive 2018",
    "LK|Sri Lanka|LKR|LKR|2|Asia/Colombo|si|ta,en|Sri Lanka PHN|MOH Sri Lanka / NMRA|Sri Lanka PDPA (9/2022)|fhir|Sri Lanka Private Medical Institutions Act 2006",
    "NP|Nepal|NPR|NPR|2|Asia/Kathmandu|ne|en|Nepal National ID / HIB|MoHP Nepal / DDA|Nepal Individual Privacy Act 2018|fhir|Constitution of Nepal Art. 35(1); PHSA 2018",
    "ID|Indonesia|IDR|IDR|2|Asia/Jakarta|id|en|NIK / SATUSEHAT IHS|Kemenkes RI / BPOM / KARS|Indonesia UU PDP (27/2022)|fhir|Indonesia Health Law 17/2023 Art. 174",
    "PH|Philippines|PHP|PHP|2|Asia/Manila|en|fil|PhilSys / PhilHealth PIN|DOH Philippines / FDA PH|Philippines DPA 2012 (RA 10173)|fhir|Philippines Anti-Hospital Deposit Law (RA 10932)",
    "MY|Malaysia|MYR|MYR|2|Asia/Kuala_Lumpur|ms|en|MyKad|MOH Malaysia / NPRA / MSQH|Malaysia PDPA 2010|fhir|Malaysia PHFSA 1998 Emergency Care",
    "KE|Kenya|KES|KES|2|Africa/Nairobi|en|sw|Kenya SHA / Maisha Namba|KMPDC / PPB Kenya|Kenya Data Protection Act 2019|fhir|Constitution of Kenya Art. 43(2); Health Act 2017",
    "NG|Nigeria|NGN|NGN|2|Africa/Lagos|en||Nigeria NIN / NHIA|FMOH / NAFDAC / MDCN|Nigeria Data Protection Act 2023|fhir|Nigeria National Health Act 2014 s. 20",
    "SG|Singapore|SGD|SGD|2|Asia/Singapore|en|zh,ms,ta|NRIC / FIN (NEHR)|MOH Singapore / HSA|Singapore PDPA 2012|fhir|Singapore Healthcare Services Act 2020",
    "AU|Australia|AUD|AUD|2|Australia/Sydney|en||IHI / Medicare Number|TGA / ACSQHC / AHPRA|Australia Privacy Act 1988|fhir|Australian NHRA Emergency Care Standard",
    "GB|United Kingdom|GBP|GBP|2|Europe/London|en|cy|NHS Number|CQC / MHRA|UK GDPR / DPA 2018|fhir|NHS Act 2006 Emergency Care Mandate",
    "DE|Germany|EUR|EUR|2|Europe/Berlin|de|en|KVNR (eGK / gematik)|BfArM / G-BA|EU GDPR / BDSG|fhir|StGB § 323c; SGB V § 76 Emergency Care",
    "FR|France|EUR|EUR|2|Europe/Paris|fr|en|INS (Carte Vitale)|HAS / ANSM|EU GDPR / Loi Informatique|fhir|Code de la sante publique Art. L6112-2",
    "CA|Canada|CAD|CAD|2|America/Toronto|en|fr|Provincial Health Card|Health Canada / Accreditation Canada|PIPEDA / PHIPA|fhir|Canada Health Act 1984 Universality",
    "US|United States|USD|USD|2|America/New_York|en|es|SSN / MBI / Enterprise MPI|CMS / FDA / TJC|HIPAA / HITECH|x12_837|EMTALA (42 U.S.C. § 1395dd)",
];
static PACKS: LazyLock<Vec<CountryPack>> =
    LazyLock::new(|| PACK_ROWS.iter().filter_map(|r| parse_pack_row(r)).collect());
/// Parses one pipe-delimited row into a [`CountryPack`].
fn parse_pack_row(row: &'static str) -> Option<CountryPack> {
    let mut p = row.split('|');
    Some(CountryPack {
        code: p.next()?,
        name: p.next()?,
        currency_code: p.next()?,
        currency_symbol: p.next()?,
        currency_minor_units: p.next()?.parse().ok()?,
        timezone: p.next()?,
        primary_language: p.next()?,
        secondary_languages: p.next()?.split(',').filter(|s| !s.is_empty()).collect(),
        health_id_system: p.next()?,
        regulatory_body: p.next()?,
        privacy_law: p.next()?,
        claims_standard: match p.next()? {
            "nhcx" => ClaimsStandard::Nhcx,
            "nphies" => ClaimsStandard::Nphies,
            "nabidh" => ClaimsStandard::Nabidh,
            "malaffi" => ClaimsStandard::Malaffi,
            "x12_837" => ClaimsStandard::X12_837,
            "fhir" => ClaimsStandard::FhirClaims,
            _ => return None,
        },
        emergency_stabilization_mandate: p.next().filter(|s| !s.is_empty()),
    })
}
