//! WhatsApp Conversational Bot state machine & post-visit Review Router (`MB-279`).
//!
//! Handles patient self-service intents (OPD appointment booking, live queue token,
//! lab PDF download, UPI bill payment) with DPDP opt-out compliance, and routes
//! post-visit star ratings: 4–5 stars -> hospital Google Review link; 1–3 stars ->
//! immediate internal service-recovery escalation.

use axum::{Extension, Json, Router, routing::post};
use medbrains_core::permissions;
use medbrains_kernel::require_permission;
use medbrains_server_core::{error::AppError, middleware::auth::Claims, state::AppState};
use serde::{Deserialize, Serialize};

/// Recognised conversational intent parsed from an inbound WhatsApp patient message.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BotIntent {
    OptOut,
    BookOpd,
    CheckQueue,
    DownloadLabPdf,
    PayUpiBill,
    SubmitRating,
    MainMenu,
}

/// Destination taken after evaluating a post-visit patient star rating (1..=5).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ReviewRouteAction {
    /// 4–5 stars: prompt patient with the hospital's public Google Review URL.
    GoogleReviewLink,
    /// 1–3 stars: open a high-priority internal service-recovery ticket for Floor Manager.
    ServiceRecoveryEscalation,
    /// Invalid or out-of-range rating value.
    InvalidRating,
}

/// Inbound WhatsApp bot evaluation request.
#[derive(Debug, Clone, Deserialize)]
pub struct BotEvaluateRequest {
    pub message_text: String,
    pub dpdp_consent_active: bool,
    pub hospital_name: String,
    pub google_review_url: Option<String>,
    pub rating_stars: Option<u8>,
}

/// Structured reply produced by the conversational bot & review router.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BotEvaluateResponse {
    pub intent: BotIntent,
    pub reply_text: String,
    pub review_action: Option<ReviewRouteAction>,
    pub escalate_to_floor_manager: bool,
    pub stop_outbound_messaging: bool,
}

/// Classifies an inbound WhatsApp message into a canonical self-service intent.
#[must_use]
pub fn classify_whatsapp_intent(raw_text: &str, rating_stars: Option<u8>) -> BotIntent {
    let text = raw_text.trim().to_ascii_lowercase();
    if matches!(text.as_str(), "stop" | "unsubscribe" | "optout" | "opt out") {
        return BotIntent::OptOut;
    }
    if rating_stars.is_some() || matches!(text.as_str(), "1" | "2" | "3" | "4" | "5") {
        return BotIntent::SubmitRating;
    }
    if text.contains("book") || text.contains("appointment") || text.contains("opd") {
        return BotIntent::BookOpd;
    }
    if text.contains("queue") || text.contains("token") || text.contains("wait") {
        return BotIntent::CheckQueue;
    }
    if text.contains("lab") || text.contains("report") || text.contains("pdf") {
        return BotIntent::DownloadLabPdf;
    }
    if text.contains("pay") || text.contains("upi") || text.contains("bill") {
        return BotIntent::PayUpiBill;
    }
    BotIntent::MainMenu
}

/// Routes a 1–5 star post-visit patient rating per hospital reputation policy.
#[must_use]
pub fn route_patient_review(stars: u8) -> ReviewRouteAction {
    match stars {
        4 | 5 => ReviewRouteAction::GoogleReviewLink,
        1..=3 => ReviewRouteAction::ServiceRecoveryEscalation,
        _ => ReviewRouteAction::InvalidRating,
    }
}

/// Builds the review response payload for a star rating submission.
fn build_rating_reply(
    stars: u8,
    hospital_name: &str,
    review_url: Option<&str>,
) -> BotEvaluateResponse {
    let action = route_patient_review(stars);
    match action {
        ReviewRouteAction::GoogleReviewLink => {
            let link = review_url.unwrap_or("https://g.page/r/hospital-review");
            BotEvaluateResponse {
                intent: BotIntent::SubmitRating,
                reply_text: format!(
                    "Thank you for rating {hospital_name} {stars}/5. Share your experience on Google: {link}"
                ),
                review_action: Some(action),
                escalate_to_floor_manager: false,
                stop_outbound_messaging: false,
            }
        }
        ReviewRouteAction::ServiceRecoveryEscalation => BotEvaluateResponse {
            intent: BotIntent::SubmitRating,
            reply_text: format!(
                "We are sorry your visit at {hospital_name} did not meet expectations. Our Floor Manager has been alerted and will call you within 15 minutes."
            ),
            review_action: Some(action),
            escalate_to_floor_manager: true,
            stop_outbound_messaging: false,
        },
        ReviewRouteAction::InvalidRating => BotEvaluateResponse {
            intent: BotIntent::SubmitRating,
            reply_text: "Please reply with a number from 1 to 5 to rate your visit.".to_string(),
            review_action: Some(action),
            escalate_to_floor_manager: false,
            stop_outbound_messaging: false,
        },
    }
}

/// Evaluates an inbound WhatsApp message against consent, intents, and review routing.
#[must_use]
pub fn evaluate_whatsapp_bot(req: &BotEvaluateRequest) -> BotEvaluateResponse {
    let intent = classify_whatsapp_intent(&req.message_text, req.rating_stars);
    if intent == BotIntent::OptOut || !req.dpdp_consent_active {
        return BotEvaluateResponse {
            intent: BotIntent::OptOut,
            reply_text:
                "You have been opted out of WhatsApp messages per DPDP consent preferences."
                    .to_string(),
            review_action: None,
            escalate_to_floor_manager: false,
            stop_outbound_messaging: true,
        };
    }

    if intent == BotIntent::SubmitRating {
        let parsed = req
            .rating_stars
            .or_else(|| req.message_text.trim().parse::<u8>().ok())
            .unwrap_or(0);
        return build_rating_reply(parsed, &req.hospital_name, req.google_review_url.as_deref());
    }

    let reply_text = match intent {
        BotIntent::BookOpd => format!(
            "Welcome to {}. Reply with specialty and preferred date to book your OPD slot.",
            req.hospital_name
        ),
        BotIntent::CheckQueue => {
            "Reply with your UHID or token number to see your live OPD queue position.".to_string()
        }
        BotIntent::DownloadLabPdf => {
            "Reply with your UHID to receive your verified lab report PDF link.".to_string()
        }
        BotIntent::PayUpiBill => {
            "Reply with your invoice number to receive a verified UPI payment link.".to_string()
        }
        BotIntent::MainMenu | BotIntent::OptOut | BotIntent::SubmitRating => format!(
            "{} Assistant: reply BOOK (OPD), QUEUE (token), LAB (PDF), PAY (UPI), or STOP to opt out.",
            req.hospital_name
        ),
    };

    BotEvaluateResponse {
        intent,
        reply_text,
        review_action: None,
        escalate_to_floor_manager: false,
        stop_outbound_messaging: false,
    }
}

/// `POST /api/marketing/whatsapp/evaluate` — evaluate a patient WhatsApp bot turn (`MB-279`).
///
/// # Errors
/// Returns `403` without `marketing.interactions.log`.
pub async fn evaluate_whatsapp_bot_handler(
    Extension(claims): Extension<Claims>,
    Json(body): Json<BotEvaluateRequest>,
) -> Result<Json<BotEvaluateResponse>, AppError> {
    require_permission(&claims, permissions::marketing::interactions::LOG)?;
    Ok(Json(evaluate_whatsapp_bot(&body)))
}

/// Sub-router mounting WhatsApp conversational bot endpoints.
pub fn routes() -> Router<AppState> {
    Router::new().route(
        "/api/marketing/whatsapp/evaluate",
        post(evaluate_whatsapp_bot_handler),
    )
}

#[cfg(test)]
mod tests {
    use super::{BotEvaluateRequest, BotIntent, ReviewRouteAction, evaluate_whatsapp_bot};

    #[test]
    fn high_rating_routes_to_google_review_without_escalation() {
        let res = evaluate_whatsapp_bot(&BotEvaluateRequest {
            message_text: "5".to_string(),
            dpdp_consent_active: true,
            hospital_name: "Rishi Hospital".to_string(),
            google_review_url: Some("https://g.page/r/rishi/review".to_string()),
            rating_stars: Some(5),
        });
        assert_eq!(res.intent, BotIntent::SubmitRating);
        assert_eq!(res.review_action, Some(ReviewRouteAction::GoogleReviewLink));
        assert!(!res.escalate_to_floor_manager);
        assert!(res.reply_text.contains("https://g.page/r/rishi/review"));
    }

    #[test]
    fn low_rating_triggers_service_recovery_escalation() {
        let res = evaluate_whatsapp_bot(&BotEvaluateRequest {
            message_text: "2".to_string(),
            dpdp_consent_active: true,
            hospital_name: "Rishi Hospital".to_string(),
            google_review_url: Some("https://g.page/r/rishi/review".to_string()),
            rating_stars: Some(2),
        });
        assert_eq!(
            res.review_action,
            Some(ReviewRouteAction::ServiceRecoveryEscalation)
        );
        assert!(res.escalate_to_floor_manager);
        assert!(!res.reply_text.contains("g.page"));
    }

    #[test]
    fn dpdp_opt_out_stops_outbound_messaging_immediately() {
        let res = evaluate_whatsapp_bot(&BotEvaluateRequest {
            message_text: "STOP".to_string(),
            dpdp_consent_active: true,
            hospital_name: "Rishi Hospital".to_string(),
            google_review_url: None,
            rating_stars: None,
        });
        assert_eq!(res.intent, BotIntent::OptOut);
        assert!(res.stop_outbound_messaging);
    }

    #[test]
    fn self_service_intents_classify_booking_queue_lab_and_upi() {
        let cases = [
            ("Book OPD appointment", BotIntent::BookOpd),
            ("Check my token queue", BotIntent::CheckQueue),
            ("Send lab report pdf", BotIntent::DownloadLabPdf),
            ("Pay bill via UPI", BotIntent::PayUpiBill),
        ];
        for (msg, expected) in cases {
            let res = evaluate_whatsapp_bot(&BotEvaluateRequest {
                message_text: msg.to_string(),
                dpdp_consent_active: true,
                hospital_name: "Rishi Hospital".to_string(),
                google_review_url: None,
                rating_stars: None,
            });
            assert_eq!(res.intent, expected);
            assert!(!res.stop_outbound_messaging);
        }
    }
}
