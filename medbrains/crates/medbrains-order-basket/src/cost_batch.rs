//! Batched O(1) lab & radiology catalog price lookups for order-basket cost preview.

use std::collections::HashMap;

use rust_decimal::Decimal;
use sqlx::{Postgres, Transaction};
use uuid::Uuid;

use crate::BasketItem;

/// Batched lookup tables for lab test prices and radiology modality/exam charge-master prices.
#[derive(Debug)]
#[allow(clippy::redundant_pub_crate)]
pub(crate) struct BasketPriceMaps {
    pub labs: HashMap<Uuid, (String, Option<Decimal>)>,
    pub radiology: HashMap<(Uuid, Option<Uuid>), (String, Option<Decimal>)>,
}

/// Fetches all lab and radiology prices referenced by `items` in at most 2 SQL round trips.
#[allow(clippy::redundant_pub_crate)]
pub(crate) async fn fetch_basket_price_maps(
    tx: &mut Transaction<'_, Postgres>,
    tenant_id: Uuid,
    items: &[BasketItem],
) -> Result<BasketPriceMaps, sqlx::Error> {
    let lab_ids: Vec<Uuid> = items
        .iter()
        .filter_map(|it| match it {
            BasketItem::Lab(l) => Some(l.test_id),
            _ => None,
        })
        .collect();
    let labs = if lab_ids.is_empty() {
        HashMap::new()
    } else {
        sqlx::query_as::<_, (Uuid, String, Option<Decimal>)>(
            "SELECT id, name, COALESCE(price, 0) FROM lab_test_catalog \
             WHERE tenant_id = $1 AND id = ANY($2)",
        )
        .bind(tenant_id)
        .bind(&lab_ids)
        .fetch_all(&mut **tx)
        .await?
        .into_iter()
        .map(|(id, name, price)| (id, (name, price)))
        .collect()
    };

    let rad_pairs: Vec<(Uuid, Option<Uuid>)> = items
        .iter()
        .filter_map(|it| match it {
            BasketItem::Radiology(r) => Some((r.modality_id, r.exam_id)),
            _ => None,
        })
        .collect();
    let radiology = if rad_pairs.is_empty() {
        HashMap::new()
    } else {
        let mod_ids: Vec<Uuid> = rad_pairs.iter().map(|(m, _)| *m).collect();
        let exam_ids: Vec<Option<Uuid>> = rad_pairs.iter().map(|(_, e)| *e).collect();
        sqlx::query_as::<_, (Uuid, Option<Uuid>, String, Option<Decimal>)>(
            "SELECT req.modality_id, req.exam_id, COALESCE(re.name, rm.name), cm.base_price \
             FROM UNNEST($2::uuid[], $3::uuid[]) AS req(modality_id, exam_id) \
             JOIN radiology_modalities rm ON rm.id = req.modality_id AND rm.tenant_id = $1 \
             LEFT JOIN radiology_exams re \
               ON re.id = req.exam_id AND re.tenant_id = rm.tenant_id AND re.deleted_at IS NULL \
             LEFT JOIN charge_master cm ON cm.tenant_id = rm.tenant_id \
               AND cm.code = COALESCE(re.charge_code, 'RAD-' || rm.code) \
               AND cm.deleted_at IS NULL AND cm.is_active",
        )
        .bind(tenant_id)
        .bind(&mod_ids)
        .bind(&exam_ids)
        .fetch_all(&mut **tx)
        .await?
        .into_iter()
        .map(|(mid, eid, label, price)| ((mid, eid), (label, price)))
        .collect()
    };

    Ok(BasketPriceMaps { labs, radiology })
}
