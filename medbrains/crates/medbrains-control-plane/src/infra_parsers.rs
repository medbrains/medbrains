//! Pure JSON parsers for official Azure, Vultr, and `OVHcloud` public pricing catalogs (CP-2a.2a).

use serde::Deserialize;

use crate::infra_pricing::InfraSizingSpec;

#[derive(Deserialize)]
struct AzureRetailResponse {
    #[serde(rename = "Items", default)]
    items: Vec<AzureRetailItem>,
}

#[derive(Deserialize)]
struct AzureRetailItem {
    #[serde(rename = "retailPrice")]
    retail_price: f64,
    #[serde(rename = "productName", default)]
    product_name: String,
    #[serde(rename = "skuName", default)]
    sku_name: String,
    #[serde(rename = "armSkuName", default)]
    arm_sku_name: String,
    #[serde(rename = "meterName", default)]
    meter_name: String,
    #[serde(rename = "unitOfMeasure", default)]
    unit_of_measure: String,
}

/// Parses Azure Retail Prices JSON for a Linux On-Demand VM hourly rate matching `expected_sku`.
#[must_use]
pub fn parse_azure_linux_vm_rate(json: &str, expected_sku: &str) -> Option<(String, f64)> {
    let parsed: AzureRetailResponse = serde_json::from_str(json).ok()?;
    parsed.items.into_iter().find_map(|i| {
        let prod = i.product_name.to_ascii_lowercase();
        let sku = i.sku_name.to_ascii_lowercase();
        let matches_sku = i.arm_sku_name == expected_sku || i.sku_name == expected_sku;
        let ok = matches_sku
            && i.retail_price > 0.0
            && i.unit_of_measure == "1 Hour"
            && !prod.contains("windows")
            && !sku.contains("spot")
            && !sku.contains("low priority");
        ok.then_some((i.product_name, i.retail_price))
    })
}

/// Parses Azure Retail Prices JSON for PostgreSQL Flexible Server exact `1 vCore` hourly rate.
#[must_use]
pub fn parse_azure_pg_vcore_rate(json: &str) -> Option<(String, f64)> {
    let parsed: AzureRetailResponse = serde_json::from_str(json).ok()?;
    parsed.items.into_iter().find_map(|i| {
        let ok = i.retail_price > 0.0
            && i.unit_of_measure == "1 Hour"
            && i.product_name.contains("Flexible Server")
            && i.meter_name == "1 vCore";
        ok.then_some((i.product_name, i.retail_price))
    })
}

#[derive(Deserialize)]
struct VultrMetalResponse {
    #[serde(default)]
    plans_metal: Vec<VultrMetalPlan>,
}

#[derive(Deserialize)]
struct VultrMetalPlan {
    id: String,
    cpu_cores: u16,
    ram: u32,
    monthly_cost: u64,
    #[serde(default)]
    locations: Vec<String>,
}

/// Selects the smallest Vultr bare-metal server matching `sizing` (preferring `region`).
#[must_use]
pub fn parse_vultr_metal(
    json: &str,
    sizing: &InfraSizingSpec,
    region: &str,
) -> Option<(String, u64, bool)> {
    let parsed: VultrMetalResponse = serde_json::from_str(json).ok()?;
    let min_ram_mb = u32::from(sizing.app_ram_gb).saturating_mul(1_024);
    let mut fits: Vec<_> = parsed
        .plans_metal
        .into_iter()
        .filter(|p| p.monthly_cost > 0 && p.cpu_cores >= sizing.app_vcpu && p.ram >= min_ram_mb)
        .collect();
    fits.sort_by_key(|p| (!p.locations.iter().any(|l| l == region), p.monthly_cost));
    fits.into_iter().next().map(|p| {
        let in_region = p.locations.iter().any(|l| l == region);
        (p.id, p.monthly_cost.saturating_mul(100), in_region)
    })
}

#[derive(Deserialize)]
struct OvhCatalogResponse {
    #[serde(default)]
    plans: Vec<OvhPlan>,
}

#[derive(Deserialize)]
struct OvhPlan {
    #[serde(rename = "planCode")]
    plan_code: String,
    #[serde(rename = "invoiceName", default)]
    invoice_name: String,
    #[serde(default)]
    pricings: Vec<OvhPricing>,
}

#[derive(Deserialize)]
struct OvhPricing {
    price: u64,
    interval: u32,
    #[serde(rename = "intervalUnit", default)]
    interval_unit: String,
    #[serde(default)]
    capacities: Vec<String>,
}

/// Parses `OVHcloud` bare-metal catalog JSON (`price` in `10^-8` units) for cheapest monthly renew.
#[must_use]
pub fn parse_ovh_baremetal(json: &str) -> Option<(String, String, u64)> {
    let parsed: OvhCatalogResponse = serde_json::from_str(json).ok()?;
    parsed
        .plans
        .into_iter()
        .filter_map(|p| {
            let micro = p
                .pricings
                .iter()
                .filter(|pr| {
                    pr.price > 0
                        && pr.interval == 1
                        && pr.interval_unit == "month"
                        && pr.capacities.iter().any(|c| c == "renew")
                })
                .map(|pr| pr.price)
                .min()?;
            let minor = micro / 1_000_000;
            (minor > 0).then_some((p.plan_code, p.invoice_name, minor))
        })
        .min_by_key(|(_, _, minor)| *minor)
}
