#![cfg(test)]

use uuid::Uuid;

use super::{
    AiBudgetTracker, AiTier as T, BudgetDecision as Bd, OcrBackend, OcrError, OcrProvider,
    OfflineOcrVerifier, TranslationCache, sha256_hex,
};

#[test]
fn budget_caps_routing_and_prompt_cache() {
    let (mut b, id) = (AiBudgetTracker::new(2), Uuid::new_v4());
    assert_eq!(b.authorize_request(id, false, false, 10), Bd::CapExceeded);
    b.set_tenant_caps(id, 100, 250);
    let r1 = b.authorize_request(id, true, false, 20);
    let r2 = b.authorize_request(id, false, false, 30);
    let r3 = b.authorize_request(id, false, true, 50);
    assert_eq!(r1, Bd::Allowed(T::LocalOnPrem));
    assert_eq!(r2, Bd::Allowed(T::HostedFast));
    assert_eq!(r3, Bd::Allowed(T::HostedReasoning));
    assert_eq!(b.authorize_request(id, false, false, 1), Bd::CapExceeded);
    let key = |p| AiBudgetTracker::prompt_cache_key(id, T::HostedFast, p);
    let (k1, k2, k3) = (key("discharge"), key("labs"), key("meds"));
    assert_eq!(k1, key("discharge"));
    b.put_cached(k1.clone(), "r1".into());
    b.put_cached(k2.clone(), "r2".into());
    assert_eq!(b.get_cached(&k1), Some("r1"));
    b.put_cached(k3.clone(), "r3".into());
    assert!(b.get_cached(&k2).is_none() && b.get_cached(&k1) == Some("r1"));
    assert_eq!(b.get_cached(&k3), Some("r3"));
}

#[test]
fn ocr_and_translation_cache_contracts() -> Result<(), OcrError> {
    let l = OfflineOcrVerifier(OcrBackend::LocalTesseract, 64);
    let c = OfflineOcrVerifier(OcrBackend::AwsTextract, 64);
    assert_eq!(
        l.extract_document(b"", "image/png"),
        Err(OcrError::EmptyInput)
    );
    let bad = l.extract_document(b"x", "a/z");
    assert_eq!(bad, Err(OcrError::UnsupportedMime("a/z".into())));
    let big = l.extract_document(&[1u8; 65], "image/png");
    assert_eq!(big, Err(OcrError::PayloadTooLarge(65, 64)));
    let res = c.extract_document(b"Take 1 tab", "text/plain")?;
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
    let s = tr.stats();
    assert_eq!((s.hits, s.misses, s.evictions, s.entries), (1, 2, 1, 2));
    Ok(())
}
