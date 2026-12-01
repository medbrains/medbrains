//! Object-bucket access as `AppState` carries it, without the AWS SDK.
//!
//! The client itself is `medbrains_s3::S3PresignClient`; keeping only the trait
//! here keeps the SDK out of every crate that depends on server-core.

use std::time::Duration;

use uuid::Uuid;

/// Presigned URLs and server-side reads against the configured object bucket.
#[async_trait::async_trait]
pub trait S3Presign: Send + Sync + std::fmt::Debug {
    /// Generate a presigned PUT URL for a direct-to-bucket upload.
    async fn presign_upload(
        &self,
        key: &str,
        mime_type: Option<&str>,
        expires: Duration,
    ) -> Result<String, S3PresignError>;

    /// Generate a presigned GET URL for downloading a file.
    async fn presign_download(
        &self,
        key: &str,
        expires: Duration,
    ) -> Result<String, S3PresignError>;

    /// Download an object's bytes directly (server-side, e.g. for OCR).
    async fn download_object(&self, key: &str) -> Result<Vec<u8>, S3PresignError>;
}

/// Build an object key for uploading a file.
///
/// Key format: `{tenant_id}/{category}/{YYYY-MM}/{uuid}/{filename}`
pub fn make_key(tenant_id: Uuid, category: &str, filename: &str) -> String {
    let month = chrono::Utc::now().format("%Y-%m");
    let safe_name = sanitize_filename(filename);
    let part = Uuid::new_v4();
    format!("{tenant_id}/{category}/{month}/{part}/{safe_name}")
}

#[derive(Debug, thiserror::Error)]
#[error("S3 presign error: {0}")]
pub struct S3PresignError(pub String);

/// Strips path traversal, keeps alphanumeric + safe chars, max 200 bytes.
fn sanitize_filename(name: &str) -> String {
    let base = std::path::Path::new(name)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("file");

    let cleaned: String = base
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || matches!(c, '-' | '_' | '.') {
                c
            } else {
                '_'
            }
        })
        .take(200)
        .collect();

    if cleaned.is_empty() {
        "file".to_owned()
    } else {
        cleaned
    }
}
