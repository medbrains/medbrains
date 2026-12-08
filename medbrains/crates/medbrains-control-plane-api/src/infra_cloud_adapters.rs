//! Optional credentialed GCP Cloud Billing and AWS Price List live adapters (CP-2a.3).
#![allow(clippy::redundant_pub_crate)]

use hmac::{Hmac, KeyInit, Mac};
use medbrains_control_plane::infra_cloud_parsers::{
    GcpN2Rates, parse_aws_get_products_hourly, scan_gcp_n2_page,
};
use medbrains_control_plane::infra_pricing::{
    InfraProvider, InfraProviderEstimate, STANDARD_MONTHLY_HOURS, hourly_to_monthly_minor,
};
use sha2::{Digest, Sha256};

use crate::infra_adapters::{EstimateCtx, get_text, line_item, live_estimate};

const GCP_COMPUTE_SKUS_URL: &str =
    "https://cloudbilling.googleapis.com/v1/services/6F81-5844-456A/skus";
const AWS_PRICING_HOST: &str = "api.pricing.us-east-1.amazonaws.com";
const AWS_PRICING_URL: &str = "https://api.pricing.us-east-1.amazonaws.com/";
const AWS_TARGET: &str = "AWSPriceListService.GetProducts";
const MAX_GCP_PAGES: usize = 3;

type HmacSha256 = Hmac<Sha256>;

/// Reads a non-empty trimmed environment variable.
fn env_non_empty(name: &str) -> Option<String> {
    std::env::var(name)
        .ok()
        .map(|s| s.trim().to_owned())
        .filter(|s| !s.is_empty())
}

/// Returns true when the requested provider has optional credentials configured in the environment.
pub(super) fn cloud_creds_configured(provider: InfraProvider) -> bool {
    match provider {
        InfraProvider::Gcp => env_non_empty("GCP_BILLING_API_KEY").is_some(),
        InfraProvider::Aws => {
            env_non_empty("AWS_ACCESS_KEY_ID").is_some()
                && env_non_empty("AWS_SECRET_ACCESS_KEY").is_some()
        }
        _ => false,
    }
}

/// Computes `HMAC-SHA256(key, data)` bytes for AWS `SigV4` key derivation.
fn hmac_sha256(key: &[u8], data: &[u8]) -> Option<Vec<u8>> {
    let mut mac = HmacSha256::new_from_slice(key).ok()?;
    mac.update(data);
    Some(mac.finalize().into_bytes().to_vec())
}

/// Builds the AWS `SigV4` `Authorization` header for `POST api.pricing.us-east-1.amazonaws.com/`.
pub(super) fn build_aws_sigv4_auth(
    access_key: &str,
    secret_key: &str,
    session_token: Option<&str>,
    amz_date: &str,
    payload: &str,
) -> Option<String> {
    let date_stamp = amz_date.get(0..8)?;
    let payload_hash = hex::encode(Sha256::digest(payload.as_bytes()));
    let (canon_hdrs, signed_hdrs) = session_token.map_or_else(
        || {
            (
                format!(
                    "content-type:application/x-amz-json-1.1\nhost:{AWS_PRICING_HOST}\nx-amz-date:{amz_date}\nx-amz-target:{AWS_TARGET}\n"
                ),
                "content-type;host;x-amz-date;x-amz-target",
            )
        },
        |tok| {
            (
                format!(
                    "content-type:application/x-amz-json-1.1\nhost:{AWS_PRICING_HOST}\nx-amz-date:{amz_date}\nx-amz-security-token:{tok}\nx-amz-target:{AWS_TARGET}\n"
                ),
                "content-type;host;x-amz-date;x-amz-security-token;x-amz-target",
            )
        },
    );
    let canon_req = format!("POST\n/\n\n{canon_hdrs}\n{signed_hdrs}\n{payload_hash}");
    let scope = format!("{date_stamp}/us-east-1/pricing/aws4_request");
    let sts = format!(
        "AWS4-HMAC-SHA256\n{amz_date}\n{scope}\n{}",
        hex::encode(Sha256::digest(canon_req.as_bytes()))
    );
    let k_date = hmac_sha256(
        format!("AWS4{secret_key}").as_bytes(),
        date_stamp.as_bytes(),
    )?;
    let k_region = hmac_sha256(&k_date, b"us-east-1")?;
    let k_svc = hmac_sha256(&k_region, b"pricing")?;
    let k_sign = hmac_sha256(&k_svc, b"aws4_request")?;
    let sig = hex::encode(hmac_sha256(&k_sign, sts.as_bytes())?);
    Some(format!(
        "AWS4-HMAC-SHA256 Credential={access_key}/{scope}, SignedHeaders={signed_hdrs}, Signature={sig}"
    ))
}

/// Fetches a live GCP Compute Engine N2 vCPU + RAM estimate when `GCP_BILLING_API_KEY` is set.
pub(super) async fn fetch_gcp_live(
    c: &reqwest::Client,
    ctx: EstimateCtx<'_>,
) -> Option<InfraProviderEstimate> {
    let api_key = env_non_empty("GCP_BILLING_API_KEY")?;
    let mut acc = GcpN2Rates::default();
    let mut token = String::new();
    for _ in 0..MAX_GCP_PAGES {
        let mut q: Vec<(&str, &str)> = vec![
            ("key", &api_key),
            ("currencyCode", ctx.currency),
            ("pageSize", "5000"),
        ];
        if !token.is_empty() {
            q.push(("pageToken", &token));
        }
        let body = get_text(c, GCP_COMPUTE_SKUS_URL, &q).await?;
        token = scan_gcp_n2_page(&body, ctx.region, &mut acc)?;
        if (acc.core_hourly.is_some() && acc.ram_hourly.is_some()) || token.is_empty() {
            break;
        }
    }
    let (core_hr, ram_hr) = (acc.core_hourly?, acc.ram_hourly?);
    let cur = acc.currency_code.as_deref().unwrap_or(ctx.currency);
    let core_unit = hourly_to_monthly_minor(core_hr, STANDARD_MONTHLY_HOURS, ctx.exponent).ok()?;
    let ram_unit = hourly_to_monthly_minor(ram_hr, STANDARD_MONTHLY_HOURS, ctx.exponent).ok()?;
    let vcpus = u32::from(ctx.sizing.app_vcpu).saturating_mul(u32::from(ctx.sizing.app_nodes));
    let ram = u32::from(ctx.sizing.app_ram_gb).saturating_mul(u32::from(ctx.sizing.app_nodes));
    let items = vec![
        line_item(
            "compute_vcpu",
            ctx.sizing.gcp_machine_type.clone(),
            "GCP N2 Instance Core".into(),
            vcpus,
            core_unit,
        ),
        line_item(
            "compute_ram",
            "n2_ram_gb".into(),
            "GCP N2 Instance RAM (GB)".into(),
            ram,
            ram_unit,
        ),
    ];
    let note =
        "Live GCP Cloud Billing API (Compute Engine N2 vCPU/RAM; Cloud SQL & disks in calculator).";
    Some(live_estimate(ctx, (cur, ctx.exponent), items, note))
}

/// Formats a UTC Unix timestamp as AWS `SigV4` `YYYYMMDDTHHMMSSZ` without external date crates.
pub(super) fn format_amz_date(unix_secs: u64) -> String {
    let days = i64::try_from(unix_secs / 86_400).unwrap_or(0);
    let rem = unix_secs % 86_400;
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = y + i64::from(m <= 2);
    format!(
        "{year:04}{m:02}{d:02}T{:02}{:02}{:02}Z",
        rem / 3_600,
        (rem % 3_600) / 60,
        rem % 60
    )
}

/// Fetches a live AWS EC2 Linux On-Demand estimate when `AWS_ACCESS_KEY_ID` & secret are set.
pub(super) async fn fetch_aws_live(
    c: &reqwest::Client,
    ctx: EstimateCtx<'_>,
) -> Option<InfraProviderEstimate> {
    if !ctx.currency.eq_ignore_ascii_case("USD") {
        return None;
    }
    let access_key = env_non_empty("AWS_ACCESS_KEY_ID")?;
    let secret_key = env_non_empty("AWS_SECRET_ACCESS_KEY")?;
    let session_token = env_non_empty("AWS_SESSION_TOKEN");
    let amz_date = format_amz_date(ctx.now_unix);
    let sku = &ctx.sizing.aws_instance_type;
    let payload = serde_json::json!({
        "ServiceCode": "AmazonEC2",
        "FormatVersion": "aws_v1",
        "MaxResults": 10,
        "Filters": [
            {"Type": "TERM_MATCH", "Field": "instanceType", "Value": sku},
            {"Type": "TERM_MATCH", "Field": "regionCode", "Value": ctx.region},
            {"Type": "TERM_MATCH", "Field": "operatingSystem", "Value": "Linux"},
            {"Type": "TERM_MATCH", "Field": "tenancy", "Value": "Shared"},
            {"Type": "TERM_MATCH", "Field": "preInstalledSw", "Value": "NA"},
            {"Type": "TERM_MATCH", "Field": "capacitystatus", "Value": "Used"}
        ]
    })
    .to_string();
    let auth = build_aws_sigv4_auth(
        &access_key,
        &secret_key,
        session_token.as_deref(),
        &amz_date,
        &payload,
    )?;
    let mut req = c
        .post(AWS_PRICING_URL)
        .header("content-type", "application/x-amz-json-1.1")
        .header("host", AWS_PRICING_HOST)
        .header("x-amz-date", &amz_date)
        .header("x-amz-target", AWS_TARGET)
        .header("authorization", auth)
        .body(payload);
    if let Some(tok) = &session_token {
        req = req.header("x-amz-security-token", tok);
    }
    let resp = req.send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let hr = parse_aws_get_products_hourly(&resp.text().await.ok()?, sku, ctx.region)?;
    let unit = hourly_to_monthly_minor(hr, STANDARD_MONTHLY_HOURS, 2).ok()?;
    let item = line_item(
        "compute",
        sku.clone(),
        format!("AWS EC2 {sku} Linux"),
        u32::from(ctx.sizing.app_nodes),
        unit,
    );
    let note = "Live AWS Price List API (EC2 Linux On-Demand USD; RDS & EBS priced in calculator).";
    Some(live_estimate(ctx, ("USD", 2), vec![item], note))
}
