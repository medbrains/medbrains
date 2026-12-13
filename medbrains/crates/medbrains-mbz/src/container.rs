//! `.mbz` (`MBZ\x01`) archive container: O(1) chunk index, `aws-lc-rs` `AES-256-GCM` per-chunk
//! AEAD, domain-separated SHA-256 Merkle root, and zero-recompression detached metadata swapping.

use crate::{
    MBZ_MAGIC, MbzError, MbzSecurity, chunk_aad, decode_chunk, encode_chunk, merkle_root,
    open_chunk, seal_chunk, sha256,
};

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
    buf.get(off..off + N)
        .and_then(|s| s.try_into().ok())
        .ok_or(MbzError::CorruptStream("truncated integer"))
}

/// Decrypt an encrypted chunk via `open_chunk` or clone plaintext depending on `hdr.encrypted`.
fn open_or_plain(
    stored: &[u8],
    hdr: &MbzHeader,
    ci: u32,
    sec: Option<&MbzSecurity>,
) -> Result<Vec<u8>, MbzError> {
    if stored.len() > MAX_CHUNK_BYTES {
        return Err(MbzError::LimitExceeded("chunk exceeds byte budget"));
    }
    if !hdr.encrypted {
        return match sec {
            Some(_) => Err(MbzError::AuthFailed("plaintext rejected when key supplied")),
            None => Ok(stored.to_vec()),
        };
    }
    let s = sec.ok_or(MbzError::AuthFailed("decryption key required"))?;
    let aad = chunk_aad(s, ci, hdr.max_error, hdr.width, hdr.height);
    open_chunk(stored, s, &aad)
}

/// Serialize header, O(1) index, chunks, and detached metadata into a `.mbz` archive buffer.
fn assemble_archive(
    chunks: &[(Vec<u8>, u16)],
    leaves: &[[u8; 32]],
    hdr_fields: ([u32; 4], u16, u8, bool),
    metadata: &[u8],
) -> Result<Vec<u8>, MbzError> {
    let (dims, chunk_slices, max_error, encrypted) = hdr_fields;
    let meta_len = u32::try_from(metadata.len()).map_err(|_| MbzError::LimitExceeded("meta"))?;
    let mut cursor = (HDR_LEN + chunks.len() * IDX_LEN) as u64;
    let mut idx = Vec::with_capacity(chunks.len() * IDX_LEN);
    for (blob, ns) in chunks {
        let blen = u32::try_from(blob.len()).map_err(|_| MbzError::LimitExceeded("chunk"))?;
        idx.extend_from_slice(&cursor.to_le_bytes());
        idx.extend_from_slice(&blen.to_le_bytes());
        idx.extend_from_slice(&ns.to_le_bytes());
        idx.extend_from_slice(&[0u8; 2]);
        cursor += u64::from(blen);
    }
    let mut out = Vec::with_capacity(usize::try_from(cursor).unwrap_or(0) + 4 + metadata.len());
    out.extend_from_slice(&MBZ_MAGIC);
    out.extend_from_slice(&[u8::from(encrypted), max_error]);
    out.extend_from_slice(&chunk_slices.to_le_bytes());
    out.extend(dims.into_iter().flat_map(u32::to_le_bytes));
    out.extend_from_slice(&cursor.to_le_bytes());
    out.extend_from_slice(&merkle_root(leaves));
    out.extend_from_slice(&idx);
    out.extend(chunks.iter().flat_map(|(b, _)| b.iter().copied()));
    out.extend_from_slice(&meta_len.to_le_bytes());
    out.extend_from_slice(metadata);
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
        return Err(MbzError::CorruptStream("empty volume or zero dimensions"));
    }
    let cs_u16 = chunk_slices.max(1);
    let cs = usize::from(cs_u16);
    let n_chunks = u32::try_from(slices.len().div_ceil(cs))
        .ok()
        .filter(|&n| n <= MAX_CHUNKS)
        .ok_or(MbzError::LimitExceeded("chunk count exceeds limit"))?;
    let dims = [w, h, slices.len()].map(|v| u32::try_from(v).ok());
    let [Some(w32), Some(h32), Some(d32)] = dims else {
        return Err(MbzError::LimitExceeded("dim overflow"));
    };
    let (mut chunks, mut leaves) = (Vec::with_capacity(n_chunks as usize), Vec::new());
    for (ci, group) in slices.chunks(cs).enumerate() {
        let plain = encode_chunk(group, w, h, max_error)?;
        if plain.len() > MAX_CHUNK_BYTES {
            return Err(MbzError::LimitExceeded("chunk exceeds byte budget"));
        }
        leaves.push(sha256(&plain));
        let idx = u32::try_from(ci).map_err(|_| MbzError::LimitExceeded("idx"))?;
        let stored = match sec {
            Some(s) => seal_chunk(&plain, s, &chunk_aad(s, idx, max_error, w32, h32))?,
            None => plain,
        };
        let ns = u16::try_from(group.len()).map_err(|_| MbzError::LimitExceeded("slices"))?;
        chunks.push((stored, ns));
    }
    assemble_archive(
        &chunks,
        &leaves,
        ([w32, h32, d32, n_chunks], cs_u16, max_error, sec.is_some()),
        metadata,
    )
}

/// Parse and validate the 64-byte `.mbz` v1 archive header without decoding any voxels.
pub fn parse_header(archive: &[u8]) -> Result<MbzHeader, MbzError> {
    if archive.len() < HDR_LEN {
        return Err(MbzError::CorruptStream("truncated mbz header"));
    }
    if archive[0..4] != MBZ_MAGIC {
        return Err(MbzError::CorruptStream("invalid mbz magic"));
    }
    let hdr = MbzHeader {
        encrypted: (archive[4] & 1) != 0,
        max_error: archive[5],
        chunk_slices: u16::from_le_bytes(read_arr(archive, 6)?),
        width: u32::from_le_bytes(read_arr(archive, 8)?),
        height: u32::from_le_bytes(read_arr(archive, 12)?),
        depth: u32::from_le_bytes(read_arr(archive, 16)?),
        num_chunks: u32::from_le_bytes(read_arr(archive, 20)?),
        meta_offset: u64::from_le_bytes(read_arr(archive, 24)?),
        merkle_root: read_arr(archive, 32)?,
    };
    let idx_end = HDR_LEN + (hdr.num_chunks as usize).saturating_mul(IDX_LEN);
    let mo = usize::try_from(hdr.meta_offset).unwrap_or(usize::MAX);
    let ok = ![hdr.width, hdr.height, hdr.depth, hdr.num_chunks].contains(&0)
        && hdr.chunk_slices > 0
        && hdr.num_chunks <= MAX_CHUNKS
        && mo >= idx_end
        && mo.saturating_add(4) <= archive.len();
    ok.then_some(hdr).ok_or(MbzError::CorruptStream(
        "invalid chunk index or meta offset",
    ))
}

/// Read byte range `(off, end)` for chunk `ci` from the O(1) index table.
fn chunk_bounds(archive: &[u8], hdr: &MbzHeader, ci: u32) -> Result<(usize, usize), MbzError> {
    if ci >= hdr.num_chunks {
        return Err(MbzError::CorruptStream("chunk index out of bounds"));
    }
    let base = HDR_LEN + (ci as usize) * IDX_LEN;
    let off = usize::try_from(u64::from_le_bytes(read_arr(archive, base)?))
        .map_err(|_| MbzError::CorruptStream("off"))?;
    let end = off
        .checked_add(u32::from_le_bytes(read_arr(archive, base + 8)?) as usize)
        .ok_or(MbzError::CorruptStream("range"))?;
    let idx_end = HDR_LEN + (hdr.num_chunks as usize) * IDX_LEN;
    let mo = usize::try_from(hdr.meta_offset).map_err(|_| MbzError::CorruptStream("meta"))?;
    (off >= idx_end && end <= mo && end <= archive.len())
        .then_some((off, end))
        .ok_or(MbzError::CorruptStream("chunk range exceeds archive"))
}

/// Decode a single random-access chunk `chunk_idx` in O(1) without decompressing other chunks.
pub fn decode_chunk_at_i16(
    archive: &[u8],
    chunk_idx: u32,
    sec: Option<&MbzSecurity>,
    max_chunk_voxels: usize,
) -> Result<Vec<i16>, MbzError> {
    let hdr = parse_header(archive)?;
    let (off, end) = chunk_bounds(archive, &hdr, chunk_idx)?;
    let (w, h) = (hdr.width as usize, hdr.height as usize);
    let plain = open_or_plain(&archive[off..end], &hdr, chunk_idx, sec)?;
    decode_chunk(&plain, w, h, max_chunk_voxels)
}

/// Decode an entire `.mbz` archive verifying every chunk's AEAD tag and the SHA-256 Merkle root.
pub fn decode_volume_i16(
    archive: &[u8],
    sec: Option<&MbzSecurity>,
    max_voxels: usize,
) -> Result<(MbzHeader, Vec<i16>), MbzError> {
    let hdr = parse_header(archive)?;
    let (w, h) = (hdr.width as usize, hdr.height as usize);
    let total_vox = w
        .checked_mul(h)
        .and_then(|v| v.checked_mul(hdr.depth as usize))
        .filter(|&v| v <= max_voxels)
        .ok_or(MbzError::LimitExceeded("volume exceeds safety limit"))?;
    let (mut vol, mut leaves) = (Vec::with_capacity(total_vox), Vec::new());
    for ci in 0..hdr.num_chunks {
        let (off, end) = chunk_bounds(archive, &hdr, ci)?;
        let plain = open_or_plain(&archive[off..end], &hdr, ci, sec)?;
        leaves.push(sha256(&plain));
        let rem = total_vox.saturating_sub(vol.len());
        vol.extend(decode_chunk(&plain, w, h, rem)?);
    }
    if merkle_root(&leaves) != hdr.merkle_root {
        return Err(MbzError::AuthFailed("merkle root mismatch"));
    }
    (vol.len() == total_vox)
        .then_some((hdr, vol))
        .ok_or(MbzError::CorruptStream("decoded voxel count mismatch"))
}

/// Extract the detached metadata bytes from a `.mbz` archive in O(1) without touching voxel chunks.
pub fn extract_metadata(archive: &[u8]) -> Result<&[u8], MbzError> {
    let off = usize::try_from(parse_header(archive)?.meta_offset)
        .map_err(|_| MbzError::CorruptStream("meta"))?;
    let end = off
        .checked_add(4 + u32::from_le_bytes(read_arr(archive, off)?) as usize)
        .ok_or(MbzError::CorruptStream("meta"))?;
    (end == archive.len())
        .then(|| &archive[off + 4..end])
        .ok_or(MbzError::CorruptStream("truncated metadata"))
}

/// Replace detached metadata in O(1) after verifying strict chunk contiguity (zero slack PHI).
pub fn replace_metadata(archive: &[u8], new_metadata: &[u8]) -> Result<Vec<u8>, MbzError> {
    let hdr = parse_header(archive)?;
    let pre = usize::try_from(hdr.meta_offset).map_err(|_| MbzError::CorruptStream("meta"))?;
    let mut expected = HDR_LEN + (hdr.num_chunks as usize) * IDX_LEN;
    for ci in 0..hdr.num_chunks {
        let (off, end) = chunk_bounds(archive, &hdr, ci)?;
        if off != expected {
            return Err(MbzError::CorruptStream("non-contiguous chunks or slack"));
        }
        expected = end;
    }
    if expected != pre {
        return Err(MbzError::CorruptStream(
            "unreferenced slack before metadata",
        ));
    }
    let mlen = u32::try_from(new_metadata.len()).map_err(|_| MbzError::LimitExceeded("meta"))?;
    let mut out = Vec::with_capacity(pre + 4 + new_metadata.len());
    out.extend_from_slice(&archive[..pre]);
    out.extend_from_slice(&mlen.to_le_bytes());
    out.extend_from_slice(new_metadata);
    Ok(out)
}
