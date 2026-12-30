//! Branchless 3D-MED + CT gantry-cliff folding + 1-byte escape codec for `.mbz`.

use crate::{MbzError, huff};

const STRIP: usize = 16;
const MAX_ENCODE_VOXELS: usize = 64 * 1024 * 1024;
const MIN16: i32 = i16::MIN as i32;
const MAX16: i32 = i16::MAX as i32;

/// ZigZag-encode a signed 16-bit residual difference into unsigned `u16`.
#[inline]
const fn zz_enc(v: i32) -> u16 {
    (((v << 1) ^ (v >> 31)) & 0xFFFF) as u16
}

/// ZigZag-decode an unsigned `u16` back into signed `i32`.
#[inline]
const fn zz_dec(u: u16) -> i32 {
    let x = u as u32;
    (x >> 1).cast_signed() ^ (-(x & 1).cast_signed())
}

/// Branchless LOCO-I Median Edge Detector (`w + n - clamp(nw, min(w,n), max(w,n))`).
#[inline]
fn med2d(w: i32, n: i32, nw: i32) -> i32 {
    w + n - nw.clamp(w.min(n), w.max(n))
}

/// Predict one voxel at `(x, y)` using branchless 3D-MED when `prev` slice is present.
#[inline]
fn predict(cur: &[i16], prev: Option<&[i16]>, w: usize, x: usize, y: usize, sent: i32) -> i32 {
    let idx = y * w + x;
    let at = |s: &[i16], i: usize| if x > 0 { i32::from(s[i]) } else { sent };
    let wv = at(cur, idx.saturating_sub(1));
    if y == 0 {
        return wv;
    }
    let nw_i = (idx - w).saturating_sub(1);
    let p2 = med2d(wv, i32::from(cur[idx - w]), at(cur, nw_i));
    let Some(p) = prev else {
        return p2;
    };
    let p3 = i32::from(p[idx])
        + (p2
            - med2d(
                at(p, idx.saturating_sub(1)),
                i32::from(p[idx - w]),
                at(p, nw_i),
            ));
    (p2 * 3 + p3 * 5 + 4) >> 3
}

/// Detect CT gantry sentinel cliff (e.g. `-3024` padding vs `-1024` air) for O(1) lossless fold.
fn detect_cliff(slices: &[&[i16]], sentinel: i16, max_error: u8) -> (bool, i16) {
    if max_error > 0 || sentinel > -2000 {
        return (false, sentinel);
    }
    match slices
        .iter()
        .flat_map(|s| s.iter().copied())
        .filter(|&v| v != sentinel)
        .min()
    {
        Some(m) if i32::from(m) - i32::from(sentinel) > 16 => (true, m.saturating_sub(1)),
        _ => (false, sentinel),
    }
}

/// Push one unsigned residual using 1-byte escape (`u < 255 -> 1B`, else `[255, lo, hi]`).
#[inline]
fn emit_vb(u: u16, stream: &mut Vec<u8>) {
    if u < 255 {
        stream.push(u as u8);
    } else {
        stream.extend_from_slice(&[255, (u & 0xFF) as u8, (u >> 8) as u8]);
    }
}

/// Read one 1-byte-escape residual from `buf` at `pos`.
#[inline]
fn read_vb(buf: &[u8], pos: &mut usize) -> Result<u16, MbzError> {
    let b = *buf
        .get(*pos)
        .ok_or(MbzError::CorruptStream("varbyte eof"))?;
    *pos += 1;
    if b < 255 {
        return Ok(u16::from(b));
    }
    let pair = buf
        .get(*pos..*pos + 2)
        .ok_or(MbzError::CorruptStream("varbyte escape eof"))?;
    *pos += 2;
    Ok(u16::from_le_bytes([pair[0], pair[1]]))
}

/// Chunk geometry & quantization: `(w, h, sentinel, sent_m, has_cliff, near)`.
struct Spec(usize, usize, i16, i16, bool, i32);

/// Quantize `raw - est` under lossless (`near == 0`) or DICOM ISO-14495-1 bounded near-lossless mode.
#[inline]
fn quantize(raw: i32, est: i32, near: i32, step: i32) -> (i32, i16) {
    if near == 0 {
        return (i32::from((raw as i16).wrapping_sub(est as i16)), raw as i16);
    }
    let diff = raw - est;
    let q = (diff + if diff >= 0 { near } else { -near }) / step;
    (q, (est + q * step).clamp(MIN16, MAX16) as i16)
}

/// Encode one slice into `stream` and `mask`, filling `curr` with reconstructed voxels for 3D prediction.
fn encode_slice(
    sl: &[i16],
    prev: Option<&[i16]>,
    curr: &mut [i16],
    sz: usize,
    s: &Spec,
    mask: &mut [u8],
    stream: &mut Vec<u8>,
) {
    let (w, h, sentinel, sent_m, has_cliff, near) = (s.0, s.1, s.2, s.3, s.4, s.5);
    let (strips, sent_i, step) = (w.div_ceil(STRIP), i32::from(sent_m), near * 2 + 1);
    curr.fill(sent_m);
    for y in 0..h {
        let row = &sl[y * w..(y + 1) * w];
        for sx in 0..strips {
            let (x0, x1) = (sx * STRIP, ((sx + 1) * STRIP).min(w));
            if row[x0..x1].iter().all(|&v| v == sentinel) {
                continue;
            }
            let bit = (sz * h + y) * strips + sx;
            mask[bit >> 3] |= 1u8 << (bit & 7);
            for x in x0..x1 {
                let raw = if has_cliff && row[x] == sentinel {
                    sent_i
                } else {
                    i32::from(row[x])
                };
                let est = predict(curr, prev, w, x, y, sent_i).clamp(MIN16, MAX16);
                let (q, rec) = quantize(raw, est, near, step);
                curr[y * w + x] = rec;
                emit_vb(zz_enc(q), stream);
            }
        }
    }
}

/// Encode a chunk of `i16` slices (`max_error = 0` bit-exact; `> 0` DICOM ISO-14495-1 near-lossless).
pub fn encode_chunk(
    slices: &[&[i16]],
    w: usize,
    h: usize,
    max_error: u8,
) -> Result<Vec<u8>, MbzError> {
    let expected = w
        .checked_mul(h)
        .ok_or(MbzError::LimitExceeded("slice dim overflow"))?;
    let n_slices = u16::try_from(slices.len())
        .map_err(|_| MbzError::LimitExceeded("slice count exceeds u16"))?;
    if slices.is_empty() || expected == 0 || slices.iter().any(|s| s.len() != expected) {
        return Err(MbzError::CorruptStream("invalid slice dimensions"));
    }
    let total_vox = expected
        .checked_mul(slices.len())
        .filter(|&v| v <= MAX_ENCODE_VOXELS)
        .ok_or(MbzError::LimitExceeded("chunk exceeds encode voxel limit"))?;
    let sentinel = slices[0][0];
    let (has_cliff, sent_m) = detect_cliff(slices, sentinel, max_error);
    let spec = Spec(w, h, sentinel, sent_m, has_cliff, i32::from(max_error));
    let mut mask = vec![0u8; (w.div_ceil(STRIP) * h * slices.len()).div_ceil(8)];
    let mut stream = Vec::with_capacity(total_vox);
    let (mut prev_buf, mut curr_buf) = (vec![sent_m; expected], vec![sent_m; expected]);
    for (sz, &sl) in slices.iter().enumerate() {
        let prev = (sz > 0).then_some(prev_buf.as_slice());
        encode_slice(sl, prev, &mut curr_buf, sz, &spec, &mut mask, &mut stream);
        std::mem::swap(&mut prev_buf, &mut curr_buf);
    }
    let comp = huff::encode_bytes(&stream);
    let mut out = Vec::with_capacity(16 + mask.len() + comp.len());
    out.extend_from_slice(&[u8::from(has_cliff), max_error]);
    out.extend_from_slice(&sentinel.to_le_bytes());
    out.extend_from_slice(&sent_m.to_le_bytes());
    out.extend_from_slice(&n_slices.to_le_bytes());
    out.extend_from_slice(&(stream.len() as u32).to_le_bytes());
    out.extend_from_slice(&(mask.len() as u32).to_le_bytes());
    out.extend_from_slice(&mask);
    out.extend_from_slice(&comp);
    Ok(out)
}

/// Decode one slice from `mask` and `stream` into `cur`, using optional `prev` slice for 3D prediction.
fn decode_slice(
    cur: &mut [i16],
    prev: Option<&[i16]>,
    sz: usize,
    s: &Spec,
    mask: &[u8],
    stream: &[u8],
    pos: &mut usize,
) -> Result<(), MbzError> {
    let (w, h, sent_i, near, step) = (s.0, s.1, i32::from(s.3), s.5, s.5 * 2 + 1);
    let strips = w.div_ceil(STRIP);
    for y in 0..h {
        for sx in 0..strips {
            let bit = (sz * h + y) * strips + sx;
            if (mask[bit >> 3] & (1u8 << (bit & 7))) == 0 {
                continue;
            }
            for x in (sx * STRIP)..(((sx + 1) * STRIP).min(w)) {
                let est = predict(cur, prev, w, x, y, sent_i).clamp(MIN16, MAX16);
                let q = zz_dec(read_vb(stream, pos)?);
                cur[y * w + x] = if near == 0 {
                    (est as i16).wrapping_add(q as i16)
                } else {
                    (est + q * step).clamp(MIN16, MAX16) as i16
                };
            }
        }
    }
    Ok(())
}

/// Decode one `.mbz` chunk back into `w * h * n_slices` `i16` voxels with strict bounds checks.
pub fn decode_chunk(
    data: &[u8],
    w: usize,
    h: usize,
    max_chunk_voxels: usize,
) -> Result<Vec<i16>, MbzError> {
    if data.len() < 16 || w == 0 || h == 0 {
        return Err(MbzError::CorruptStream("truncated chunk header"));
    }
    let (has_cliff, near) = (data[0] != 0, i32::from(data[1]));
    let sentinel = i16::from_le_bytes([data[2], data[3]]);
    let sent_m = i16::from_le_bytes([data[4], data[5]]);
    let n_slices = usize::from(u16::from_le_bytes([data[6], data[7]]));
    let stream_len = u32::from_le_bytes([data[8], data[9], data[10], data[11]]) as usize;
    let mask_len = u32::from_le_bytes([data[12], data[13], data[14], data[15]]) as usize;
    let total_vox = w
        .checked_mul(h)
        .and_then(|v| v.checked_mul(n_slices))
        .ok_or(MbzError::LimitExceeded("voxel overflow"))?;
    let max_stream = total_vox.saturating_mul(3);
    if n_slices == 0 || total_vox > max_chunk_voxels || stream_len > max_stream {
        return Err(MbzError::LimitExceeded("chunk size exceeds safety limit"));
    }
    if mask_len != (w.div_ceil(STRIP) * h * n_slices).div_ceil(8) || data.len() < 16 + mask_len {
        return Err(MbzError::CorruptStream("invalid chunk mask"));
    }
    let mask = &data[16..16 + mask_len];
    let stream = huff::decode_bytes(&data[16 + mask_len..], stream_len, max_stream)?;
    let spec = Spec(w, h, sentinel, sent_m, has_cliff, near);
    let (mut pos, mut vol) = (0usize, vec![sent_m; total_vox]);
    for sz in 0..n_slices {
        let base = sz * w * h;
        let (prev_part, cur_part) = vol.split_at_mut(base);
        let prev = (sz > 0).then(|| &prev_part[base - w * h..base]);
        decode_slice(
            &mut cur_part[..w * h],
            prev,
            sz,
            &spec,
            mask,
            &stream,
            &mut pos,
        )?;
    }
    if pos != stream.len() {
        return Err(MbzError::CorruptStream("unused residual bytes"));
    }
    if has_cliff {
        vol.iter_mut()
            .filter(|v| **v == sent_m)
            .for_each(|v| *v = sentinel);
    }
    Ok(vol)
}
