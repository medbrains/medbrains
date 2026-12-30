#![cfg(test)]
//! Unit tests for Azure, Vultr, and `OVHcloud` public catalog JSON parsers (CP-2a.2a).

use crate::infra_parsers::{
    parse_azure_linux_vm_rate, parse_azure_pg_vcore_rate, parse_ovh_baremetal, parse_vultr_metal,
};
use crate::infra_pricing::{InfraPricingError, InfraSizingInput, size_hospital_infra};

#[test]
fn parses_azure_vultr_and_ovh_catalog_fixtures() -> Result<(), InfraPricingError> {
    let az_vm = r#"{"Items":[
        {"retailPrice":0.10,"productName":"Virtual Machines Dsv5 Series","skuName":"Standard_D2s_v5","armSkuName":"Standard_D2s_v5","unitOfMeasure":"1 Hour"},
        {"retailPrice":0.40,"productName":"Virtual Machines Dsv5 Windows","skuName":"Standard_D4s_v5","armSkuName":"Standard_D4s_v5","unitOfMeasure":"1 Hour"},
        {"retailPrice":0.07,"productName":"Virtual Machines Dsv5 Series","skuName":"Standard_D4s_v5 Spot","armSkuName":"Standard_D4s_v5","unitOfMeasure":"1 Hour"},
        {"retailPrice":0.202,"productName":"Virtual Machines Dsv5 Series","skuName":"Standard_D4s_v5","armSkuName":"Standard_D4s_v5","unitOfMeasure":"1 Hour"}
    ]}"#;
    assert_eq!(
        parse_azure_linux_vm_rate(az_vm, "Standard_D4s_v5"),
        Some(("Virtual Machines Dsv5 Series".into(), 0.202))
    );
    let az_pg = r#"{"Items":[
        {"retailPrice":2.008,"productName":"Azure Database for PostgreSQL Flexible Server","meterName":"16 vCore","unitOfMeasure":"1 Hour"},
        {"retailPrice":0.1425,"productName":"Azure Database for PostgreSQL Flexible Server","meterName":"1 vCore","unitOfMeasure":"1 Hour"}
    ]}"#;
    assert!(parse_azure_pg_vcore_rate(az_pg).is_some_and(|(_, r)| (r - 0.1425).abs() < 1e-9));

    let sizing = size_hospital_infra(&InfraSizingInput {
        campuses: 1,
        total_beds: 100,
        icu_beds: 12,
        clinical_seats: 150,
        has_radiology_pacs: true,
        high_availability: false,
    })?;
    let vultr = r#"{"plans_metal":[
        {"id":"vbm-4c-32gb","cpu_cores":4,"ram":32768,"monthly_cost":120,"locations":["sgp"]},
        {"id":"vbm-4c-32gb-bom","cpu_cores":4,"ram":32768,"monthly_cost":135,"locations":["bom","sgp"]}
    ]}"#;
    assert_eq!(
        parse_vultr_metal(vultr, &sizing, "bom"),
        Some(("vbm-4c-32gb-bom".into(), 13_500, true))
    );
    assert_eq!(parse_vultr_metal("not-json", &sizing, "bom"), None);

    let ovh = r#"{"plans":[{"planCode":"infra-3","invoiceName":"INFRA-3","pricings":[
        {"price":0,"interval":0,"intervalUnit":"none","capacities":["installation"]},
        {"price":30100000000,"interval":1,"intervalUnit":"month","capacities":["renew"]}
    ]}]}"#;
    assert_eq!(
        parse_ovh_baremetal(ovh),
        Some(("infra-3".into(), "INFRA-3".into(), 30_100))
    );
    Ok(())
}
