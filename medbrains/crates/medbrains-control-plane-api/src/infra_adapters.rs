//! Live official provider pricing API adapters (Azure, Vultr) with bounded TTL cache (CP-2a.2).
#![allow(clippy::redundant_pub_crate)]

use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use medbrains_control_plane::infra_parsers::{
    parse_azure_linux_vm_rate, parse_azure_pg_vcore_rate, parse_vultr_metal,
};
use medbrains_control_plane::infra_pricing::{
    InfraLineItem, InfraProvider, InfraProviderEstimate, InfraSizingSpec, PriceSourceKind,
    STANDARD_MONTHLY_HOURS, fallback_estimate, hourly_to_monthly_minor,
};

const MAX_CACHE_ENTRIES: usize = 256;
const CACHE_TTL_SECS: u64 = 6 * 3_600;
const NEGATIVE_CACHE_TTL_SECS: u64 = 120;
const AZURE_RETAIL_URL: &str = "https://prices.azure.com/api/retail/prices";
const VULTR_METAL_URL: &str = "https://api.vultr.com/v2/plans-metal";

#[derive(Debug, Clone)]
struct CachedEstimate {
    fetched_at: u64,
    ttl_secs: u64,
    estimate: InfraProviderEstimate,
}

/// Shared immutable context for a single provider estimate lookup.
#[derive(Clone, Copy)]
pub(super) struct EstimateCtx<'a> {
    pub provider: InfraProvider,
    pub region: &'a str,
    pub currency: &'a str,
    pub exponent: u8,
    pub sizing: &'a InfraSizingSpec,
    pub now_unix: u64,
}

/// Global bounded in-memory cache keyed by provider, region, sizing tuple, and currency.
fn price_cache() -> &'static Mutex<HashMap<String, CachedEstimate>> {
    static CACHE: OnceLock<Mutex<HashMap<String, CachedEstimate>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

/// Shared strict-timeout HTTP client for official vendor pricing endpoints.
fn http_client() -> Option<&'static reqwest::Client> {
    static CLIENT: OnceLock<Option<reqwest::Client>> = OnceLock::new();
    CLIENT
        .get_or_init(|| {
            reqwest::Client::builder()
                .timeout(Duration::from_secs(5))
                .user_agent("MedBrains-ControlPlane/2.0")
                .build()
                .ok()
        })
        .as_ref()
}

/// Looks up a fresh cached estimate (positive or negative) within its recorded TTL.
pub(super) fn cache_get(key: &str, now_unix: u64) -> Option<InfraProviderEstimate> {
    let entry = price_cache().lock().ok()?.get(key).cloned()?;
    if now_unix.saturating_sub(entry.fetched_at) <= entry.ttl_secs {
        let mut hit = entry.estimate;
        if hit.source == PriceSourceKind::LiveProviderApi {
            hit.source = PriceSourceKind::CachedProviderApi;
        }
        return Some(hit);
    }
    None
}

/// Inserts an estimate into the bounded cache with `ttl_secs`, evicting the oldest if full.
pub(super) fn cache_put(key: String, now: u64, ttl_secs: u64, estimate: InfraProviderEstimate) {
    let Ok(mut guard) = price_cache().lock() else {
        return;
    };
    if guard.len() >= MAX_CACHE_ENTRIES && !guard.contains_key(&key) {
        let oldest = guard
            .iter()
            .min_by_key(|(_, v)| v.fetched_at)
            .map(|(k, _)| k.clone());
        if let Some(k) = oldest {
            guard.remove(&k);
        }
    }
    guard.insert(
        key,
        CachedEstimate {
            fetched_at: now,
            ttl_secs,
            estimate,
        },
    );
}

/// Issues a bounded GET request and returns the response body text on HTTP 2xx.
pub(super) async fn get_text(
    client: &reqwest::Client,
    url: &str,
    query: &[(&str, &str)],
) -> Option<String> {
    let resp = client.get(url).query(query).send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }
    resp.text().await.ok()
}

/// Constructs a monthly infrastructure line item with saturating multiplication.
pub(super) fn line_item(
    cat: &str,
    sku: String,
    desc: String,
    qty: u32,
    unit: u64,
) -> InfraLineItem {
    InfraLineItem {
        category: cat.into(),
        provider_sku: sku,
        description: desc,
        quantity: qty,
        unit_monthly_minor: unit,
        monthly_minor: unit.saturating_mul(u64::from(qty)),
    }
}

/// Builds a normalized live-API `InfraProviderEstimate` summing all `items`.
pub(super) fn live_estimate(
    ctx: EstimateCtx<'_>,
    currency: (&str, u8),
    items: Vec<InfraLineItem>,
    note: &str,
) -> InfraProviderEstimate {
    let total = items
        .iter()
        .fold(0_u64, |acc, i| acc.saturating_add(i.monthly_minor));
    InfraProviderEstimate {
        provider: ctx.provider,
        region: ctx.region.into(),
        currency_code: currency.0.into(),
        minor_unit_exponent: currency.1,
        source: PriceSourceKind::LiveProviderApi,
        fetched_at_unix: Some(ctx.now_unix),
        calculator_url: ctx.provider.official_calculator_url().into(),
        sizing: ctx.sizing.clone(),
        items,
        monthly_total_minor: Some(total),
        notes: vec![note.into()],
    }
}

/// Queries Microsoft Azure Retail Prices API with an `OData` `$filter`.
async fn azure_get(c: &reqwest::Client, cur: &str, filter: &str) -> Option<String> {
    let q = [("currencyCode", cur), ("$filter", filter)];
    get_text(c, AZURE_RETAIL_URL, &q).await
}

/// Fetches Azure VM compute and PostgreSQL Flexible Server lines concurrently; requires both.
async fn fetch_azure_live(
    c: &reqwest::Client,
    ctx: EstimateCtx<'_>,
) -> Option<InfraProviderEstimate> {
    let sku = &ctx.sizing.azure_vm_sku;
    let vm_f = format!(
        "serviceName eq 'Virtual Machines' and armRegionName eq '{}' and armSkuName eq '{sku}' and priceType eq 'Consumption'",
        ctx.region
    );
    let pg_f = format!(
        "serviceName eq 'Azure Database for PostgreSQL' and armRegionName eq '{}' and priceType eq 'Consumption'",
        ctx.region
    );
    let (vm_body, pg_body) = tokio::join!(
        azure_get(c, ctx.currency, &vm_f),
        azure_get(c, ctx.currency, &pg_f)
    );
    let (vm_desc, vm_hr) = parse_azure_linux_vm_rate(&vm_body?, sku)?;
    let (pg_desc, pg_hr) = parse_azure_pg_vcore_rate(&pg_body?)?;
    let vm_unit = hourly_to_monthly_minor(vm_hr, STANDARD_MONTHLY_HOURS, ctx.exponent).ok()?;
    let pg_unit = hourly_to_monthly_minor(pg_hr, STANDARD_MONTHLY_HOURS, ctx.exponent).ok()?;
    let mult: u32 = if ctx.sizing.db_ha_standby { 2 } else { 1 };
    let db_qty = u32::from(ctx.sizing.db_vcpu).saturating_mul(mult);
    let nodes = u32::from(ctx.sizing.app_nodes);
    let pg_sku = "postgresql_flexible_vcore".into();
    let items = vec![
        line_item("compute", sku.clone(), vm_desc, nodes, vm_unit),
        line_item("database", pg_sku, pg_desc, db_qty, pg_unit),
    ];
    let note = "Live Azure Retail Prices API (disks/egress priced in calculator).";
    let cur = (ctx.currency, ctx.exponent);
    Some(live_estimate(ctx, cur, items, note))
}

/// Fetches a live sizing-matched bare-metal estimate from Vultr's public catalog API (USD).
async fn fetch_vultr_live(
    c: &reqwest::Client,
    ctx: EstimateCtx<'_>,
) -> Option<InfraProviderEstimate> {
    let body = get_text(c, VULTR_METAL_URL, &[]).await?;
    let (id, unit, in_reg) = parse_vultr_metal(&body, ctx.sizing, ctx.region)?;
    let note = if in_reg {
        "Live Vultr Bare Metal API (USD)."
    } else {
        "Live Vultr API (USD; nearest region)."
    };
    let desc = format!("Vultr Bare Metal {id}");
    let item = line_item(
        "bare_metal",
        id,
        desc,
        u32::from(ctx.sizing.app_nodes),
        unit,
    );
    Some(live_estimate(ctx, ("USD", 2), vec![item], note))
}

/// Builds an honest non-live fallback estimate from `ctx` and `note`.
fn fallback(ctx: EstimateCtx<'_>, note: &str) -> InfraProviderEstimate {
    let (p, r, cur) = (ctx.provider, ctx.region.into(), ctx.currency.into());
    fallback_estimate(p, r, cur, ctx.exponent, ctx.sizing.clone(), note.into())
}

/// Resolves one provider's infrastructure estimate using cache, live official API, or fallback.
pub(super) async fn estimate_provider(ctx: EstimateCtx<'_>) -> InfraProviderEstimate {
    if ctx.provider == InfraProvider::SovereignOnPrem {
        return fallback(
            ctx,
            "Sovereign air-gap / on-prem hardware BOM (no cloud billing).",
        );
    }
    let live_supported = matches!(
        ctx.provider,
        InfraProvider::Azure | InfraProvider::VultrBareMetal
    ) || crate::infra_cloud_adapters::cloud_creds_configured(ctx.provider);
    if !live_supported {
        return fallback(ctx, "Open official calculator for exact regional pricing.");
    }
    let s = ctx.sizing;
    let key = format!(
        "{:?}:{}:{}:{}x{}c{}g:db{}c{}:{}:{}",
        ctx.provider,
        ctx.region,
        s.azure_vm_sku,
        s.app_nodes,
        s.app_vcpu,
        s.app_ram_gb,
        s.db_vcpu,
        s.db_ha_standby,
        ctx.currency,
        ctx.exponent,
    );
    if let Some(hit) = cache_get(&key, ctx.now_unix) {
        return hit;
    }
    let live = match (http_client(), ctx.provider) {
        (Some(c), InfraProvider::Azure) => fetch_azure_live(c, ctx).await,
        (Some(c), InfraProvider::VultrBareMetal) => fetch_vultr_live(c, ctx).await,
        (Some(c), InfraProvider::Gcp) => crate::infra_cloud_adapters::fetch_gcp_live(c, ctx).await,
        (Some(c), InfraProvider::Aws) => crate::infra_cloud_adapters::fetch_aws_live(c, ctx).await,
        _ => None,
    };
    if let Some(est) = live {
        cache_put(key, ctx.now_unix, CACHE_TTL_SECS, est.clone());
        return est;
    }
    let miss = fallback(
        ctx,
        "Live vendor API unavailable — open official calculator.",
    );
    cache_put(key, ctx.now_unix, NEGATIVE_CACHE_TTL_SECS, miss.clone());
    miss
}
