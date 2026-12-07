//! Internal bounded state and entry representation for [`crate::TempStore`].

use std::collections::HashMap;
use std::time::Instant;

use uuid::Uuid;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub(super) enum KeyKind {
    Bytes,
    Hash,
}

pub(super) type MapKey = (Uuid, KeyKind, String);

pub(super) struct FieldEntry {
    pub(super) expires_at: Instant,
    pub(super) value: Vec<u8>,
}

pub(super) enum EntryValue {
    Bytes(Vec<u8>),
    Hash(HashMap<String, FieldEntry>),
}

impl EntryValue {
    /// Approximate payload byte footprint of this entry.
    pub(super) fn byte_len(&self) -> usize {
        match self {
            Self::Bytes(b) => b.len(),
            Self::Hash(h) => h.iter().map(|(k, v)| k.len() + v.value.len()).sum(),
        }
    }
}

pub(super) struct Entry {
    pub(super) expires_at: Instant,
    pub(super) value: EntryValue,
}

pub(super) struct StoreState {
    pub(super) max_entries: usize,
    pub(super) max_bytes: usize,
    pub(super) max_hash_fields: usize,
    pub(super) entries: HashMap<MapKey, Entry>,
    pub(super) total_bytes: usize,
}

impl StoreState {
    /// Remove expired keys and hash fields, recalculating `total_bytes` (keys + values).
    pub(super) fn purge_expired(&mut self, now: Instant) {
        self.entries.retain(|_, e| e.expires_at > now);
        for entry in self.entries.values_mut() {
            if let EntryValue::Hash(fields) = &mut entry.value {
                fields.retain(|_, v| v.expires_at > now);
            }
        }
        self.total_bytes = self
            .entries
            .iter()
            .map(|(k, e)| k.2.len() + e.value.byte_len())
            .sum();
    }

    /// Return `true` when inserting/growing fits key & byte bounds (never wipes live keys).
    pub(super) fn has_room(&mut self, is_new: bool, add: usize, now: Instant) -> bool {
        let full = is_new && self.entries.len() >= self.max_entries;
        if full || self.total_bytes.saturating_add(add) > self.max_bytes {
            self.purge_expired(now);
        }
        (!is_new || self.entries.len() < self.max_entries)
            && self.total_bytes.saturating_add(add) <= self.max_bytes
    }

    /// Remove a key and subtract its key + value byte footprint.
    pub(super) fn remove(&mut self, key: &MapKey) -> Option<Entry> {
        let old = self.entries.remove(key)?;
        let size = key.2.len() + old.value.byte_len();
        self.total_bytes = self.total_bytes.saturating_sub(size);
        Some(old)
    }

    /// Insert or replace `key` if bounds allow, updating `total_bytes` (key + value).
    pub(super) fn put(
        &mut self,
        key: MapKey,
        expires_at: Instant,
        value: EntryValue,
        now: Instant,
    ) -> bool {
        let is_new = !self.entries.contains_key(&key);
        let prev = self
            .entries
            .get(&key)
            .map_or(0, |e| key.2.len() + e.value.byte_len());
        let next = key.2.len() + value.byte_len();
        if !self.has_room(is_new, next.saturating_sub(prev), now) {
            return false;
        }
        self.entries.insert(key, Entry { expires_at, value });
        self.total_bytes = self.total_bytes.saturating_sub(prev).saturating_add(next);
        true
    }

    /// Return a live mutable temp hash table, purging it if expired.
    pub(super) fn live_hash_mut(
        &mut self,
        tenant_id: Uuid,
        table: &str,
        now: Instant,
    ) -> Option<&mut HashMap<String, FieldEntry>> {
        let k = (tenant_id, KeyKind::Hash, table.to_owned());
        if self.entries.get(&k).is_some_and(|e| e.expires_at <= now) {
            let _ = self.remove(&k);
            return None;
        }
        match self.entries.get_mut(&k).map(|e| &mut e.value) {
            Some(EntryValue::Hash(fields)) => Some(fields),
            _ => None,
        }
    }

    /// Set a field inside a temp hash table, enforcing field and byte bounds.
    pub(super) fn hset(
        &mut self,
        tenant_id: Uuid,
        table: &str,
        field: &str,
        value: Vec<u8>,
        ttls: (std::time::Duration, std::time::Duration),
        now: Instant,
    ) -> bool {
        let (field_ttl, table_ttl) = ttls;
        let k = (tenant_id, KeyKind::Hash, table.to_owned());
        if self.entries.get(&k).is_some_and(|e| e.expires_at <= now) {
            let _ = self.remove(&k);
        }
        let is_new = !self.entries.contains_key(&k);
        let prev = match self.entries.get(&k).map(|e| &e.value) {
            Some(EntryValue::Hash(fs)) => fs.get(field).map_or(0, |f| field.len() + f.value.len()),
            _ => 0,
        };
        let next = field.len() + value.len() + if is_new { table.len() } else { 0 };
        if !self.has_room(is_new, next.saturating_sub(prev), now) {
            return false;
        }
        let max_fields = self.max_hash_fields;
        let entry = self.entries.entry(k).or_insert_with(|| Entry {
            expires_at: now + table_ttl,
            value: EntryValue::Hash(HashMap::new()),
        });
        entry.expires_at = entry.expires_at.max(now + table_ttl);
        let EntryValue::Hash(fields) = &mut entry.value else {
            return false;
        };
        if !fields.contains_key(field) && fields.len() >= max_fields {
            fields.retain(|_, v| v.expires_at > now);
            if fields.len() >= max_fields {
                return false;
            }
        }
        fields.insert(
            field.to_owned(),
            FieldEntry {
                expires_at: now + field_ttl,
                value,
            },
        );
        self.total_bytes = self.total_bytes.saturating_sub(prev).saturating_add(next);
        true
    }
}
