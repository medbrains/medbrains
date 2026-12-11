#![cfg(test)]

use chrono::NaiveDate;
use uuid::Uuid;

use super::{
    AiBudgetTracker, AiTier as T, BudgetDecision as Bd, OcrBackend, OcrError, OcrProvider,
    OfflineOcrVerifier, TranslationCache, sha256_hex,
};

#[test]
fn budget_caps_preserve_spend_and_roll_over() -> Result<(), &'static str> {
    let d1 = NaiveDate::from_ymd_opt(2026, 10, 30).ok_or("d1")?;
    let d2 = NaiveDate::from_ymd_opt(2026, 10, 31).ok_or("d2")?;
    let m2 = NaiveDate::from_ymd_opt(2026, 11, 1).ok_or("m2")?;
    let (mut b, id) = (AiBudgetTracker::new(2), Uuid::new_v4());
    let uncfg = b.authorize_request(id, false, false, 10, d1);
    assert_eq!(uncfg, Bd::CapExceeded);
    b.set_tenant_caps(id, 100, 150);
    let mut go = |l, d, c, day| b.authorize_request(id, l, d, c, day);
    assert_eq!(go(true, false, 20, d1), Bd::Allowed(T::LocalOnPrem));
    assert_eq!(go(false, false, 30, d1), Bd::Allowed(T::HostedFast));
    assert_eq!(go(false, true, 50, d1), Bd::Allowed(T::HostedReasoning));
    assert_eq!(go(false, false, 1, d1), Bd::CapExceeded);
    drop(go);
    b.set_tenant_caps(id, 100, 150);
    let mut go = |c, day| b.authorize_request(id, false, false, c, day);
    assert_eq!(go(1, d1), Bd::CapExceeded);
    assert_eq!(go(40, d2), Bd::Allowed(T::HostedFast));
    // Backdated / midnight-race timestamp clamps to d2 instead of locking out the tenant.
    assert_eq!(go(10, d1), Bd::Allowed(T::HostedFast));
    assert_eq!(go(1, d2), Bd::CapExceeded);
    assert_eq!(go(100, m2), Bd::Allowed(T::HostedFast));
    Ok(())
}

#[test]
fn prompt_ocr_and_translation_contracts() -> Result<(), OcrError> {
    let (mut b, id) = (AiBudgetTracker::new(2), Uuid::new_v4());
    let key = |p| AiBudgetTracker::prompt_cache_key(id, T::HostedFast, p);
    let (k1, k2, k3) = (key("discharge"), key("labs"), key("meds"));
    assert_eq!(k1, key("discharge"));
    b.put_cached(k1.clone(), "r1".into());
    b.put_cached(k2.clone(), "r2".into());
    assert_eq!(b.get_cached(&k1), Some("r1"));
    b.put_cached(k3.clone(), "r3".into());
    assert!(b.get_cached(&k2).is_none() && b.get_cached(&k1) == Some("r1"));
    assert_eq!(b.get_cached(&k3), Some("r3"));
    let loc = OfflineOcrVerifier(OcrBackend::LocalTesseract, 64);
    let cld = OfflineOcrVerifier(OcrBackend::AwsTextract, 64);
    let ex = |b, m| loc.extract_document(b, m);
    assert_eq!(ex(b"", "image/png"), Err(OcrError::EmptyInput));
    assert_eq!(
        ex(b"x", "a/z"),
        Err(OcrError::UnsupportedMime("a/z".into()))
    );
    assert_eq!(
        ex(&[1u8; 65], "image/png"),
        Err(OcrError::PayloadTooLarge(65, 64))
    );
    let res = cld.extract_document(b"Take 1 tab", "text/plain")?;
    assert_eq!(res.backend, OcrBackend::AwsTextract);
    assert_eq!(res.text, "Take 1 tab");
    assert_eq!(res.document_sha256, sha256_hex(b"Take 1 tab"));
    let mut tr = TranslationCache::new(2);
    assert_eq!(tr.get("Token 14", "ta"), None);
    tr.insert("Token 14", "TA", "டோக்கன் 14".into());
    tr.insert("After food", "hi", "भोजन के बाद".into());
    assert_eq!(tr.get("Token 14", "ta"), Some("டோக்கன் 14"));
    tr.insert("Follow up", "es", "Control".into());
    assert_eq!(tr.get("After food", "hi"), None);
    let st = tr.stats();
    assert_eq!((st.hits, st.misses, st.evictions, st.entries), (1, 2, 1, 2));
    Ok(())
}
