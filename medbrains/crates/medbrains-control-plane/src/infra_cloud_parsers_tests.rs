#![cfg(test)]
//! Unit tests for GCP Cloud Billing Catalog and AWS Price List `GetProducts` parsers (CP-2a.3).

use crate::infra_cloud_parsers::{GcpN2Rates, parse_aws_get_products_hourly, scan_gcp_n2_page};

#[test]
fn parses_gcp_n2_core_and_ram_and_ignores_spot_or_other_regions() {
    let page = r#"{
      "skus": [
        {
          "description": "Spot Preemptible N2 Instance Core running in Mumbai",
          "category": { "usageType": "Preemptible" },
          "serviceRegions": ["asia-south1"],
          "pricingInfo": [{ "pricingExpression": { "tieredRates": [{ "unitPrice": { "currencyCode": "USD", "units": "0", "nanos": 9000000 } }] } }]
        },
        {
          "description": "N2 Instance Core running in Mumbai",
          "category": { "usageType": "OnDemand" },
          "serviceRegions": ["asia-south1"],
          "pricingInfo": [{ "pricingExpression": { "tieredRates": [{ "unitPrice": { "currencyCode": "USD", "units": "0", "nanos": 38025000 } }] } }]
        },
        {
          "description": "N2 Instance Ram running in Mumbai",
          "category": { "usageType": "OnDemand" },
          "serviceRegions": ["asia-south1"],
          "pricingInfo": [{ "pricingExpression": { "tieredRates": [{ "unitPrice": { "currencyCode": "USD", "units": "0", "nanos": 5097000 } }] } }]
        },
        {
          "description": "N2 Instance Core running in Frankfurt",
          "category": { "usageType": "OnDemand" },
          "serviceRegions": ["europe-west3"],
          "pricingInfo": [{ "pricingExpression": { "tieredRates": [{ "unitPrice": { "currencyCode": "USD", "units": "0", "nanos": 99000000 } }] } }]
        }
      ],
      "nextPageToken": "tok-2"
    }"#;
    let mut acc = GcpN2Rates::default();
    let next = scan_gcp_n2_page(page, "asia-south1", &mut acc);
    assert_eq!(next.as_deref(), Some("tok-2"));
    assert_eq!(acc.currency_code.as_deref(), Some("USD"));
    assert!(
        acc.core_hourly
            .is_some_and(|r| (r - 0.038_025).abs() < 1e-9)
    );
    assert!(acc.ram_hourly.is_some_and(|r| (r - 0.005_097).abs() < 1e-9));
}

#[test]
fn parses_aws_get_products_and_verifies_exact_linux_shared_regional_sku() {
    let win = r#"{"product":{"attributes":{"instanceType":"m6i.xlarge","regionCode":"ap-south-1","operatingSystem":"Windows","tenancy":"Shared","preInstalledSw":"NA","capacitystatus":"Used"}},"terms":{"OnDemand":{"o1":{"priceDimensions":{"d1":{"pricePerUnit":{"USD":"0.41"}}}}}}}"#;
    let ded = r#"{"product":{"attributes":{"instanceType":"m6i.xlarge","regionCode":"ap-south-1","operatingSystem":"Linux","tenancy":"Dedicated","preInstalledSw":"NA","capacitystatus":"Used"}},"terms":{"OnDemand":{"o2":{"priceDimensions":{"d2":{"pricePerUnit":{"USD":"0.35"}}}}}}}"#;
    let other_reg = r#"{"product":{"attributes":{"instanceType":"m6i.xlarge","regionCode":"us-east-1","operatingSystem":"Linux","tenancy":"Shared","preInstalledSw":"NA","capacitystatus":"Used"}},"terms":{"OnDemand":{"o3":{"priceDimensions":{"d3":{"pricePerUnit":{"USD":"0.19"}}}}}}}"#;
    let right = r#"{"product":{"attributes":{"instanceType":"m6i.xlarge","regionCode":"ap-south-1","operatingSystem":"Linux","tenancy":"Shared","preInstalledSw":"NA","capacitystatus":"Used"}},"terms":{"OnDemand":{"o4":{"priceDimensions":{"d4":{"pricePerUnit":{"USD":"0.2040000000"}}}}}}}"#;
    let body = serde_json::json!({ "PriceList": [win, ded, other_reg, right] }).to_string();
    let rate = parse_aws_get_products_hourly(&body, "m6i.xlarge", "ap-south-1");
    assert!(rate.is_some_and(|r| (r - 0.204).abs() < 1e-9));
    assert_eq!(
        parse_aws_get_products_hourly(&body, "m6i.2xlarge", "ap-south-1"),
        None
    );
    assert_eq!(
        parse_aws_get_products_hourly(&body, "m6i.xlarge", "eu-central-1"),
        None
    );
}
