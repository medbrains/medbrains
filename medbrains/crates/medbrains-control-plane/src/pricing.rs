//! Four-axis Control Plane pricing calculator with currency-agnostic tax policies (CP-1c).

use crate::intake::PackageEdition;
pub use crate::pricing_types::{
    BillingCycle, MeterRates, MeteredEnvelope, PriceCatalog, PricingAxis, PricingError,
    PricingQuote, QuoteLineItem, QuoteRequest, TaxComponent, TaxLine, TierBand,
};

const BPS_SCALE: u128 = 10_000;
const MAX_DISCOUNT_BPS: u32 = 5_000;
const MAX_TAX_BPS: u32 = 10_000;

/// Stable catalog lookup key for a [`PackageEdition`].
#[must_use]
pub const fn edition_key(edition: PackageEdition) -> &'static str {
    match edition {
        PackageEdition::ClinicStarter => "clinic_starter",
        PackageEdition::MultiSpecialtyGrowth => "multi_specialty_growth",
        PackageEdition::TertiaryEnterprise => "tertiary_enterprise",
        PackageEdition::SovereignAirGap => "sovereign_air_gap",
    }
}

/// Computes `round_half_up(amount * bps / 10_000)` in `u128`, failing closed on `u64` overflow.
fn apply_bps(amount: u64, bps: u32) -> Result<u64, PricingError> {
    let num = u128::from(amount)
        .checked_mul(u128::from(bps))
        .and_then(|v| v.checked_add(BPS_SCALE / 2))
        .ok_or(PricingError::Overflow)?;
    u64::try_from(num / BPS_SCALE).map_err(|_| PricingError::Overflow)
}

/// Validates catalog bounds, currency code, discount ceilings, and ascending capacity bands.
fn validate_inputs(cat: &PriceCatalog, req: &QuoteRequest) -> Result<(), PricingError> {
    if cat.currency_code.len() != 3 || !cat.currency_code.bytes().all(|b| b.is_ascii_uppercase()) {
        return Err(PricingError::InvalidCurrency);
    }
    if req.campuses == 0 {
        return Err(PricingError::ZeroCampuses);
    }
    for bps in [cat.annual_discount_bps, cat.multi_campus_discount_bps] {
        if bps > MAX_DISCOUNT_BPS {
            return Err(PricingError::InvalidDiscount(bps));
        }
    }
    if cat.capacity_bands.is_empty()
        || cat.capacity_bands[0].up_to == 0
        || cat
            .capacity_bands
            .windows(2)
            .any(|w| w[0].up_to >= w[1].up_to)
    {
        return Err(PricingError::InvalidTierBands);
    }
    for tax in &req.tax_components {
        if tax.label.trim().is_empty() || tax.rate_bps > MAX_TAX_BPS {
            return Err(PricingError::InvalidTax(tax.label.clone()));
        }
    }
    Ok(())
}

/// Calculates progressive tiered capacity cost across ordered [`TierBand`] intervals.
fn price_capacity_bands(units: u32, bands: &[TierBand]) -> Result<u64, PricingError> {
    let (mut prev, mut total) = (0u32, 0u64);
    for (idx, band) in bands.iter().enumerate() {
        if units <= prev {
            break;
        }
        let cap = if idx + 1 == bands.len() {
            units
        } else {
            units.min(band.up_to)
        };
        let cost = u64::from(cap.saturating_sub(prev))
            .checked_mul(band.unit_price_minor)
            .ok_or(PricingError::Overflow)?;
        total = total.checked_add(cost).ok_or(PricingError::Overflow)?;
        prev = band.up_to;
    }
    Ok(total)
}

/// Appends axes 1–3 (base platform, billable bricks, and progressive capacity tier).
fn push_core_axes(
    items: &mut Vec<QuoteLineItem>,
    cat: &PriceCatalog,
    req: &QuoteRequest,
) -> Result<(), PricingError> {
    let ed_key = edition_key(req.edition);
    let base_unit = cat.edition_base_minor.get(ed_key).copied().unwrap_or(0);
    let base_amt = base_unit
        .checked_mul(u64::from(req.campuses))
        .ok_or(PricingError::Overflow)?;
    items.push(QuoteLineItem {
        axis: PricingAxis::BasePlatform,
        code: ed_key.to_owned(),
        quantity: u64::from(req.campuses),
        unit_minor: base_unit,
        amount_minor: base_amt,
    });
    for (brick, state) in &req.bricks {
        // Statutory read-only archive and disabled bricks are never billed.
        let unit = if state.is_billable() {
            cat.brick_overrides_minor
                .get(brick)
                .copied()
                .unwrap_or(cat.default_brick_minor)
        } else {
            0
        };
        items.push(QuoteLineItem {
            axis: PricingAxis::BrickSubscription,
            code: brick.clone(),
            quantity: 1,
            unit_minor: unit,
            amount_minor: unit,
        });
    }
    let (cap_code, cap_qty) = if req.total_beds > 0 {
        ("beds", req.total_beds)
    } else {
        ("clinical_seats", req.clinical_seats)
    };
    let cap_amt = price_capacity_bands(cap_qty, &cat.capacity_bands)?;
    items.push(QuoteLineItem {
        axis: PricingAxis::CapacityTier,
        code: cap_code.to_owned(),
        quantity: u64::from(cap_qty),
        unit_minor: cap_amt.checked_div(u64::from(cap_qty)).unwrap_or(0),
        amount_minor: cap_amt,
    });
    Ok(())
}

/// Appends axis-4 metered line items for non-zero usage counters.
fn push_metered_items(
    items: &mut Vec<QuoteLineItem>,
    env: MeteredEnvelope,
    rates: MeterRates,
) -> Result<(), PricingError> {
    let pairs = [
        ("sms_units", env.sms_units, rates.sms_unit_minor),
        (
            "whatsapp_units",
            env.whatsapp_units,
            rates.whatsapp_unit_minor,
        ),
        (
            "ai_tokens_thousands",
            env.ai_tokens_thousands,
            rates.ai_thousand_tokens_minor,
        ),
        (
            "compose_api_thousands",
            env.compose_api_thousands,
            rates.compose_thousand_calls_minor,
        ),
        (
            "object_storage_gb",
            env.object_storage_gb,
            rates.object_storage_gb_minor,
        ),
        (
            "backup_storage_gb",
            env.backup_storage_gb,
            rates.backup_storage_gb_minor,
        ),
    ];
    for (code, qty, unit) in pairs {
        if qty == 0 {
            continue;
        }
        let amount = qty.checked_mul(unit).ok_or(PricingError::Overflow)?;
        items.push(QuoteLineItem {
            axis: PricingAxis::MeteredUsage,
            code: code.to_owned(),
            quantity: qty,
            unit_minor: unit,
            amount_minor: amount,
        });
    }
    Ok(())
}

/// Computes multi-campus and annual discounts plus declarative tax lines.
fn compute_totals(
    cat: &PriceCatalog,
    req: &QuoteRequest,
    cycle_subtotal: u64,
) -> Result<(u64, u64, Vec<TaxLine>, u64), PricingError> {
    let campus_disc = if req.campuses > 1 {
        apply_bps(cycle_subtotal, cat.multi_campus_discount_bps)?
    } else {
        0
    };
    let after_campus = cycle_subtotal.saturating_sub(campus_disc);
    let annual_disc = if req.billing_cycle == BillingCycle::Annual {
        apply_bps(after_campus, cat.annual_discount_bps)?
    } else {
        0
    };
    let discount = campus_disc
        .checked_add(annual_disc)
        .ok_or(PricingError::Overflow)?;
    let net = cycle_subtotal.saturating_sub(discount);
    let mut tax_lines = Vec::with_capacity(req.tax_components.len());
    let mut tax_total = 0u64;
    for comp in &req.tax_components {
        let amt = apply_bps(net, comp.rate_bps)?;
        tax_total = tax_total.checked_add(amt).ok_or(PricingError::Overflow)?;
        tax_lines.push(TaxLine {
            label: comp.label.clone(),
            rate_bps: comp.rate_bps,
            amount_minor: amt,
        });
    }
    let total = net.checked_add(tax_total).ok_or(PricingError::Overflow)?;
    Ok((discount, net, tax_lines, total))
}

/// Computes an itemized 4-axis commercial [`PricingQuote`] in integer minor currency units.
///
/// # Errors
/// Returns [`PricingError`] on invalid currency/bands/discounts/taxes or integer overflow.
pub fn calculate_quote(
    cat: &PriceCatalog,
    req: &QuoteRequest,
) -> Result<PricingQuote, PricingError> {
    validate_inputs(cat, req)?;
    let mut items = Vec::new();
    push_core_axes(&mut items, cat, req)?;
    push_metered_items(&mut items, req.metered, cat.meter_rates)?;
    let monthly = items
        .iter()
        .try_fold(0u64, |acc, it| acc.checked_add(it.amount_minor))
        .ok_or(PricingError::Overflow)?;
    let months = if req.billing_cycle == BillingCycle::Annual {
        12
    } else {
        1
    };
    let cycle_subtotal = monthly.checked_mul(months).ok_or(PricingError::Overflow)?;
    let (discount_minor, net_before_tax_minor, tax_lines, total_minor) =
        compute_totals(cat, req, cycle_subtotal)?;
    Ok(PricingQuote {
        currency_code: cat.currency_code.clone(),
        minor_unit_exponent: cat.minor_unit_exponent,
        billing_cycle: req.billing_cycle,
        items,
        monthly_subtotal_minor: monthly,
        cycle_subtotal_minor: cycle_subtotal,
        discount_minor,
        net_before_tax_minor,
        tax_lines,
        total_minor,
    })
}
