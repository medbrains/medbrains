//! `.mbz` v1 container: O(1) index, `AES-256-GCM` AEAD (bound to dims + Merkle root), detached metadata.
//! Plaintext archives (`sec = None`) carry unkeyed SHA-256 Merkle integrity only.

use std::borrow::Cow;

use crate::MbzError::{self, AuthFailed, CorruptStream, LimitExceeded};
use crate::{MBZ_MAGIC, MbzSecurity, chunk_aad, decode_chunk, encode_chunk, merkle_root};
use crate::{open_chunk, seal_chunk, sha256};

const HDR_LEN: usize = 64;
const IDX_LEN: usize = 16;
const MAX_CHUNKS: u32 = 65_536;
const MAX_CHUNK_BYTES: usize = 128 * 1024 * 1024;

/// Parsed 64-byte `.mbz` v1 archive header.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MbzHeader {
    pub encrypted: bool,
    pub max_error: u8,
    pub chunk_slices: u16,
    pub width: u32,
    pub height: u32,
    pub depth: u32,
    pub num_chunks: u32,
    pub meta_offset: u64,
    pub merkle_root: [u8; 32],
}

/// Read `N` bytes starting at `off` from `buf`.
fn read_arr<const N: usize>(buf: &[u8], off: usize) -> Result<[u8; N], MbzError> {
    let e = CorruptStream("truncated integer");
    buf.get(off..off + N)
        .and_then(|s| s.try_into().ok())
        .ok_or(e)
}

/// Build a 32-byte per-chunk AEAD AAD binding chunk geometry, volume dimensions, and Merkle root.
fn volume_aad(sec: &MbzSecurity, ci: u32, hdr: &MbzHeader) -> [u8; 32] {
    let mut b = [0u8; 74];
    b[..32].copy_from_slice(&chunk_aad(sec, ci, hdr.max_error, hdr.width, hdr.height));
    b[32..36].copy_from_slice(&hdr.depth.to_le_bytes());
    b[36..40].copy_from_slice(&hdr.num_chunks.to_le_bytes());
    b[40..42].copy_from_slice(&hdr.chunk_slices.to_le_bytes());
    b[42..74].copy_from_slice(&hdr.merkle_root);
    sha256(&b)
}

/// Decrypt an encrypted chunk via `open_chunk` or borrow plaintext depending on `hdr.encrypted`.
fn open_or_plain<'a>(
    b: &'a [u8],
    hdr: &MbzHeader,
    ci: u32,
    sec: Option<&MbzSecurity>,
) -> Result<Cow<'a, [u8]>, MbzError> {
    if b.len() > MAX_CHUNK_BYTES {
        return Err(LimitExceeded("chunk exceeds byte budget"));
    }
    match (hdr.encrypted, sec) {
        (false, Some(_)) => Err(AuthFailed("plaintext rejected when key supplied")),
        (false, None) => Ok(Cow::Borrowed(b)),
        (true, None) => Err(AuthFailed("decryption key required")),
        (true, Some(s)) => open_chunk(b, s, &volume_aad(s, ci, hdr)).map(Cow::Owned),
    }
}

/// Serialize header, O(1) index, chunks, and detached metadata into a `.mbz` archive buffer.
fn assemble(chunks: &[(Vec<u8>, u16)], hdr: &MbzHeader, m: &[u8]) -> Result<Vec<u8>, MbzError> {
    let mlen = u32::try_from(m.len()).map_err(|_| LimitExceeded("meta"))?;
    let mut cur = (HDR_LEN + chunks.len() * IDX_LEN) as u64;
    let mut idx = Vec::with_capacity(chunks.len() * IDX_LEN);
    for (blob, ns) in chunks {
        let blen = u32::try_from(blob.len()).map_err(|_| LimitExceeded("chunk"))?;
        idx.extend_from_slice(&cur.to_le_bytes());
        idx.extend_from_slice(&blen.to_le_bytes());
        idx.extend_from_slice(&ns.to_le_bytes());
        idx.extend_from_slice(&[0u8; 2]);
        cur += u64::from(blen);
    }
    let mut out = Vec::with_capacity(usize::try_from(cur).unwrap_or(0) + 4 + m.len());
    out.extend_from_slice(&MBZ_MAGIC);
    out.extend_from_slice(&[u8::from(hdr.encrypted), hdr.max_error]);
    out.extend_from_slice(&hdr.chunk_slices.to_le_bytes());
    let dims = [hdr.width, hdr.height, hdr.depth, hdr.num_chunks];
    out.extend(dims.into_iter().flat_map(u32::to_le_bytes));
    out.extend_from_slice(&cur.to_le_bytes());
    out.extend_from_slice(&hdr.merkle_root);
    out.extend_from_slice(&idx);
    out.extend(chunks.iter().flat_map(|(b, _)| b.iter().copied()));
    out.extend_from_slice(&mlen.to_le_bytes());
    out.extend_from_slice(m);
    Ok(out)
}

/// Encode a 3D `i16` medical volume into a complete `.mbz` archive with O(1) index & Merkle root.
pub fn encode_volume_i16(
    slices: &[&[i16]],
    w: usize,
    h: usize,
    chunk_slices: u16,
    max_error: u8,
    metadata: &[u8],
    sec: Option<&MbzSecurity>,
) -> Result<Vec<u8>, MbzError> {
    if slices.is_empty() || w == 0 || h == 0 {
        return Err(CorruptStream("empty volume or zero dimensions"));
    }
    let cs = usize::from(chunk_slices.max(1));
    let u32_of = |v| u32::try_from(v).map_err(|_| LimitExceeded("dim overflow"));
    let num_chunks = u32_of(slices.len().div_ceil(cs))?;
    if num_chunks > MAX_CHUNKS {
        return Err(LimitExceeded("chunk count exceeds limit"));
    }
    let (mut chunks, mut leaves) = (Vec::with_capacity(num_chunks as usize), Vec::new());
    for group in slices.chunks(cs) {
        let plain = encode_chunk(group, w, h, max_error)?;
        if plain.len() > MAX_CHUNK_BYTES {
            return Err(LimitExceeded("chunk exceeds byte budget"));
        }
        leaves.push(sha256(&plain));
        chunks.push((
            plain,
            u16::try_from(group.len()).map_err(|_| LimitExceeded("slices"))?,
        ));
    }
    let hdr = MbzHeader {
        encrypted: sec.is_some(),
        max_error,
        chunk_slices: chunk_slices.max(1),
        width: u32_of(w)?,
        height: u32_of(h)?,
        depth: u32_of(slices.len())?,
        num_chunks,
        meta_offset: 0,
        merkle_root: merkle_root(&leaves),
    };
    if let Some(s) = sec {
        for (ci, (buf, _)) in chunks.iter_mut().enumerate() {
            *buf = seal_chunk(buf, s, &volume_aad(s, u32_of(ci)?, &hdr))?;
        }
    }
    assemble(&chunks, &hdr, metadata)
}

/// Parse and validate the 64-byte `.mbz` v1 archive header without decoding any voxels.
pub fn parse_header(a: &[u8]) -> Result<MbzHeader, MbzError> {
    if a.len() < HDR_LEN {
        return Err(CorruptStream("truncated mbz header"));
    }
    if a[0..4] != MBZ_MAGIC {
        return Err(CorruptStream("invalid mbz magic"));
    }
    let hdr = MbzHeader {
        encrypted: (a[4] & 1) != 0,
        max_error: a[5],
        chunk_slices: u16::from_le_bytes(read_arr(a, 6)?),
        width: u32::from_le_bytes(read_arr(a, 8)?),
        height: u32::from_le_bytes(read_arr(a, 12)?),
        depth: u32::from_le_bytes(read_arr(a, 16)?),
        num_chunks: u32::from_le_bytes(read_arr(a, 20)?),
        meta_offset: u64::from_le_bytes(read_arr(a, 24)?),
        merkle_root: read_arr(a, 32)?,
    };
    let idx_end = HDR_LEN + (hdr.num_chunks as usize).saturating_mul(IDX_LEN);
    let mo = usize::try_from(hdr.meta_offset).unwrap_or(usize::MAX);
    let bad = [hdr.width, hdr.height, hdr.depth, hdr.num_chunks].contains(&0)
        || hdr.chunk_slices == 0
        || hdr.num_chunks > MAX_CHUNKS
        || mo < idx_end
        || mo.saturating_add(4) > a.len();
    let e = CorruptStream("invalid chunk index or meta offset");
    (!bad).then_some(hdr).ok_or(e)
}

/// Read byte range `(off, end)` for chunk `ci` from the O(1) index and enforce zero reserved bytes.
fn chunk_bounds(a: &[u8], hdr: &MbzHeader, ci: u32) -> Result<(usize, usize), MbzError> {
    if ci >= hdr.num_chunks {
        return Err(CorruptStream("chunk index out of bounds"));
    }
    let b = HDR_LEN + (ci as usize) * IDX_LEN;
    if read_arr::<2>(a, b + 14)? != [0, 0] {
        return Err(CorruptStream("nonzero reserved index bytes"));
    }
    let off =
        usize::try_from(u64::from_le_bytes(read_arr(a, b)?)).map_err(|_| CorruptStream("off"))?;
    let blen = u32::from_le_bytes(read_arr(a, b + 8)?) as usize;
    let end = off.checked_add(blen).ok_or(CorruptStream("range"))?;
    let idx_end = HDR_LEN + (hdr.num_chunks as usize) * IDX_LEN;
    let mo = usize::try_from(hdr.meta_offset).map_err(|_| CorruptStream("meta"))?;
    (off >= idx_end && end <= mo && end <= a.len())
        .then_some((off, end))
        .ok_or(CorruptStream("chunk range exceeds archive"))
}

/// Verify strict chunk contiguity (no overlaps, aliases, gaps, or nonzero reserved bytes).
fn verify_contiguous_index(a: &[u8], hdr: &MbzHeader) -> Result<usize, MbzError> {
    let pre = usize::try_from(hdr.meta_offset).map_err(|_| CorruptStream("meta"))?;
    let mut exp = HDR_LEN + (hdr.num_chunks as usize) * IDX_LEN;
    for ci in 0..hdr.num_chunks {
        let (off, end) = chunk_bounds(a, hdr, ci)?;
        if off != exp {
            return Err(CorruptStream("non-contiguous chunks or slack"));
        }
        exp = end;
    }
    (exp == pre)
        .then_some(pre)
        .ok_or(CorruptStream("unreferenced slack before metadata"))
}

/// Decode a single random-access chunk `ci` in O(1) without decompressing other chunks.
pub fn decode_chunk_at_i16(
    a: &[u8],
    ci: u32,
    sec: Option<&MbzSecurity>,
    max: usize,
) -> Result<Vec<i16>, MbzError> {
    let hdr = parse_header(a)?;
    let (off, end) = chunk_bounds(a, &hdr, ci)?;
    let plain = open_or_plain(&a[off..end], &hdr, ci, sec)?;
    decode_chunk(&plain, hdr.width as usize, hdr.height as usize, max)
}

/// Decode an entire `.mbz` archive verifying strict chunk contiguity, AEAD tags, and Merkle root.
pub fn decode_volume_i16(
    a: &[u8],
    sec: Option<&MbzSecurity>,
    max: usize,
) -> Result<(MbzHeader, Vec<i16>), MbzError> {
    let hdr = parse_header(a)?;
    verify_contiguous_index(a, &hdr)?;
    let (w, h) = (hdr.width as usize, hdr.height as usize);
    let tv = w
        .checked_mul(h)
        .and_then(|v| v.checked_mul(hdr.depth as usize))
        .filter(|&v| v <= max)
        .ok_or(LimitExceeded("volume exceeds safety limit"))?;
    let (mut vol, mut leaves) = (Vec::with_capacity(tv), Vec::new());
    for ci in 0..hdr.num_chunks {
        let (off, end) = chunk_bounds(a, &hdr, ci)?;
        let plain = open_or_plain(&a[off..end], &hdr, ci, sec)?;
        leaves.push(sha256(&plain));
        vol.extend(decode_chunk(&plain, w, h, tv.saturating_sub(vol.len()))?);
    }
    if merkle_root(&leaves) != hdr.merkle_root {
        return Err(AuthFailed("merkle root mismatch"));
    }
    (vol.len() == tv)
        .then_some((hdr, vol))
        .ok_or(CorruptStream("decoded voxel count mismatch"))
}

/// Extract the detached metadata bytes from a `.mbz` archive in O(1) without touching voxel chunks.
pub fn extract_metadata(a: &[u8]) -> Result<&[u8], MbzError> {
    let off = usize::try_from(parse_header(a)?.meta_offset).map_err(|_| CorruptStream("meta"))?;
    let end = off
        .checked_add(4 + u32::from_le_bytes(read_arr(a, off)?) as usize)
        .ok_or(CorruptStream("meta"))?;
    (end == a.len())
        .then(|| &a[off + 4..end])
        .ok_or(CorruptStream("truncated metadata"))
}

/// Replace detached metadata in O(1) after verifying strict chunk contiguity and zero reserved bytes.
pub fn replace_metadata(a: &[u8], m: &[u8]) -> Result<Vec<u8>, MbzError> {
    let pre = verify_contiguous_index(a, &parse_header(a)?)?;
    let mlen = u32::try_from(m.len()).map_err(|_| LimitExceeded("meta"))?;
    let mut out = Vec::with_capacity(pre + 4 + m.len());
    out.extend_from_slice(&a[..pre]);
    out.extend_from_slice(&mlen.to_le_bytes());
    out.extend_from_slice(m);
    Ok(out)
}
