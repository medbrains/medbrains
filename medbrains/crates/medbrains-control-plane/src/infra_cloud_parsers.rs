//! Official GCP Cloud Billing Catalog and AWS Price List `GetProducts` JSON parsers (CP-2a.3).

use serde::Deserialize;
use serde_json::Value;

#[derive(Deserialize)]
struct GcpSkuPage {
    #[serde(default)]
    skus: Vec<GcpSku>,
    #[serde(default, rename = "nextPageToken")]
    next_page_token: String,
}

#[derive(Deserialize)]
struct GcpSku {
    #[serde(default)]
    description: String,
    #[serde(default)]
    category: GcpCategory,
    #[serde(default, rename = "serviceRegions")]
    service_regions: Vec<String>,
    #[serde(default, rename = "pricingInfo")]
    pricing_info: Vec<GcpPricingInfo>,
}

#[derive(Default, Deserialize)]
struct GcpCategory {
    #[serde(default, rename = "usageType")]
    usage_type: String,
}

#[derive(Deserialize)]
struct GcpPricingInfo {
    #[serde(default, rename = "pricingExpression")]
    pricing_expression: GcpPricingExpr,
}

#[derive(Default, Deserialize)]
struct GcpPricingExpr {
    #[serde(default, rename = "tieredRates")]
    tiered_rates: Vec<GcpTierRate>,
}

#[derive(Deserialize)]
struct GcpTierRate {
    #[serde(default, rename = "unitPrice")]
    unit_price: GcpMoney,
}

#[derive(Default, Deserialize)]
struct GcpMoney {
    #[serde(default, rename = "currencyCode")]
    currency_code: String,
    #[serde(default)]
    units: String,
    #[serde(default)]
    nanos: i64,
}

/// Partial GCP Compute Engine N2 On-Demand hourly rates accumulated across paginated SKU responses.
#[derive(Debug, Default, Clone, PartialEq)]
pub struct GcpN2Rates {
    pub core_hourly: Option<f64>,
    pub ram_hourly: Option<f64>,
    pub currency_code: Option<String>,
}

/// Converts a Google Money `(units, nanos)` pair into a positive finite hourly float.
fn gcp_money_to_f64(m: &GcpMoney) -> Option<f64> {
    let whole: f64 = if m.units.is_empty() {
        0.0
    } else {
        m.units.parse::<i64>().ok()? as f64
    };
    let frac = (m.nanos as f64) / 1_000_000_000.0;
    let total = whole + frac;
    (total.is_finite() && total > 0.0).then_some(total)
}

/// Extracts positive On-Demand N2 Core and N2 RAM hourly rates from one GCP SKU catalog page.
///
/// Updates `acc` in place and returns `nextPageToken` (empty when no further page exists).
pub fn scan_gcp_n2_page(body: &str, region: &str, acc: &mut GcpN2Rates) -> Option<String> {
    let page: GcpSkuPage = serde_json::from_str(body).ok()?;
    for sku in page.skus {
        if sku.category.usage_type != "OnDemand" || !sku.service_regions.iter().any(|r| r == region)
        {
            continue;
        }
        let d = &sku.description;
        if d.contains("Preemptible")
            || d.contains("Spot")
            || d.contains("Sole Tenancy")
            || d.contains("Custom")
        {
            continue;
        }
        let is_core = d.contains("N2 Instance Core");
        let is_ram = d.contains("N2 Instance Ram");
        if !is_core && !is_ram {
            continue;
        }
        let Some(money) = sku
            .pricing_info
            .first()
            .and_then(|p| p.pricing_expression.tiered_rates.first())
            .map(|t| &t.unit_price)
        else {
            continue;
        };
        let Some(rate) = gcp_money_to_f64(money) else {
            continue;
        };
        if is_core && acc.core_hourly.is_none() {
            acc.core_hourly = Some(rate);
            acc.currency_code = Some(money.currency_code.clone());
        } else if is_ram && acc.ram_hourly.is_none() {
            acc.ram_hourly = Some(rate);
            if acc.currency_code.is_none() {
                acc.currency_code = Some(money.currency_code.clone());
            }
        }
    }
    Some(page.next_page_token)
}

#[derive(Deserialize)]
struct AwsPriceListResp {
    #[serde(default, rename = "PriceList")]
    price_list: Vec<String>,
}

/// Extracts the positive On-Demand Linux/Shared USD hourly rate for `(expected_instance, expected_region)`.
#[must_use]
pub fn parse_aws_get_products_hourly(
    body: &str,
    expected_instance: &str,
    expected_region: &str,
) -> Option<f64> {
    let resp: AwsPriceListResp = serde_json::from_str(body).ok()?;
    for raw in resp.price_list {
        let Ok(doc) = serde_json::from_str::<Value>(&raw) else {
            continue;
        };
        let attrs = doc
            .pointer("/product/attributes")
            .and_then(Value::as_object);
        let attr = |k: &str| attrs.and_then(|m| m.get(k)).and_then(Value::as_str);
        if attr("instanceType") != Some(expected_instance)
            || attr("regionCode") != Some(expected_region)
            || attr("operatingSystem") != Some("Linux")
            || attr("tenancy") != Some("Shared")
            || attr("preInstalledSw") != Some("NA")
            || attr("capacitystatus") != Some("Used")
        {
            continue;
        }
        let Some(on_demand) = doc.pointer("/terms/OnDemand").and_then(Value::as_object) else {
            continue;
        };
        for offer in on_demand.values() {
            let Some(dims) = offer.get("priceDimensions").and_then(Value::as_object) else {
                continue;
            };
            for dim in dims.values() {
                let usd = dim
                    .pointer("/pricePerUnit/USD")
                    .and_then(Value::as_str)
                    .and_then(|s| s.parse::<f64>().ok());
                if let Some(rate) = usd
                    && rate.is_finite()
                    && rate > 0.0
                {
                    return Some(rate);
                }
            }
        }
    }
    None
}
