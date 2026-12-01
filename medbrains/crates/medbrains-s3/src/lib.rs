//! The S3-compatible object bucket behind file uploads.
//!
//! The one crate that compiles the AWS SDK. `medbrains-server-core` holds the
//! [`S3Presign`] trait that `AppState` carries; the server builds this client at
//! boot and hands it over, so the ~120 crates that only see `AppState` never
//! build or link the SDK.

use std::time::Duration;

use async_trait::async_trait;
use aws_sdk_s3::{
    Client,
    config::{Credentials, Region},
    presigning::PresigningConfig,
};
use medbrains_server_core::config::AppConfig;
use medbrains_server_core::s3_presign::{S3Presign, S3PresignError};

/// Generates presigned upload (PUT) and download (GET) URLs for S3-compatible storage.
#[derive(Debug, Clone)]
pub struct S3PresignClient {
    client: Client,
    bucket: String,
}

impl S3PresignClient {
    /// Builds the client from `S3_*` config; `None` when no bucket is set, which
    /// is how dev and on-prem installs without object storage run.
    pub async fn from_config(cfg: &AppConfig) -> Option<Self> {
        let bucket = cfg.s3_bucket.clone()?;
        let region = cfg
            .s3_region
            .clone()
            .unwrap_or_else(|| "ap-south-1".to_owned());

        let mut builder =
            aws_config::defaults(aws_config::BehaviorVersion::latest()).region(Region::new(region));

        if let (Some(key_id), Some(secret)) = (
            cfg.s3_access_key_id.clone(),
            cfg.s3_secret_access_key.clone(),
        ) {
            builder = builder.credentials_provider(Credentials::new(
                key_id,
                secret,
                None,
                None,
                "medbrains-config",
            ));
        }

        let sdk_config = builder.load().await;
        let mut s3_config = aws_sdk_s3::config::Builder::from(&sdk_config);

        if let Some(ref endpoint) = cfg.s3_endpoint {
            s3_config = s3_config.endpoint_url(endpoint).force_path_style(true);
        }

        let client = Client::from_conf(s3_config.build());
        tracing::info!(bucket = %bucket, "S3 presign client initialised");
        Some(Self { client, bucket })
    }
}

/// Turns any SDK error into the trait's error, keeping its message.
fn sdk_error(e: impl std::fmt::Display) -> S3PresignError {
    S3PresignError(e.to_string())
}

#[async_trait]
impl S3Presign for S3PresignClient {
    /// Generate a presigned PUT URL for a direct-to-S3 upload.
    async fn presign_upload(
        &self,
        key: &str,
        mime_type: Option<&str>,
        expires: Duration,
    ) -> Result<String, S3PresignError> {
        let mut req = self.client.put_object().bucket(&self.bucket).key(key);

        if let Some(ct) = mime_type {
            req = req.content_type(ct);
        }

        let presigned = req
            .presigned(PresigningConfig::expires_in(expires).map_err(sdk_error)?)
            .await
            .map_err(sdk_error)?;

        Ok(presigned.uri().to_string())
    }

    /// Generate a presigned GET URL for downloading a file.
    async fn presign_download(
        &self,
        key: &str,
        expires: Duration,
    ) -> Result<String, S3PresignError> {
        let presigned = self
            .client
            .get_object()
            .bucket(&self.bucket)
            .key(key)
            .presigned(PresigningConfig::expires_in(expires).map_err(sdk_error)?)
            .await
            .map_err(sdk_error)?;

        Ok(presigned.uri().to_string())
    }

    /// Download an object's bytes directly (server-side, e.g. for OCR).
    async fn download_object(&self, key: &str) -> Result<Vec<u8>, S3PresignError> {
        let output = self
            .client
            .get_object()
            .bucket(&self.bucket)
            .key(key)
            .send()
            .await
            .map_err(sdk_error)?;
        let body = output.body.collect().await.map_err(sdk_error)?;
        Ok(body.to_vec())
    }
}
