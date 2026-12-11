//! Pure safe Rust length-limited (<= 12-bit) canonical Huffman coder for `.mbz`.

use std::cmp::Reverse;
use std::collections::BinaryHeap;

use crate::MbzError;

const MAX_LEN: usize = 12;
const LUT_SZ: usize = 1 << MAX_LEN;

/// Build length-limited (<= 12 bits) Huffman code lengths from symbol frequencies.
fn build_lengths(counts: &[u32; 256]) -> [u8; 256] {
    let mut syms: Vec<(u64, u16)> = (0..256u16)
        .filter_map(|s| {
            let c = counts[usize::from(s)];
            (c > 0).then_some((u64::from(c), s))
        })
        .collect();
    let mut lens = [0u8; 256];
    if syms.len() <= 1 {
        lens[syms.first().map_or(0, |x| usize::from(x.1))] = 1;
        return lens;
    }
    let mut parent = [0u16; 512];
    let mut heap: BinaryHeap<Reverse<(u64, u16)>> = syms.iter().map(|&x| Reverse(x)).collect();
    let mut next = 256u16;
    while let (Some(Reverse((c1, n1))), Some(Reverse((c2, n2)))) = (heap.pop(), heap.pop()) {
        parent[usize::from(n1)] = next;
        parent[usize::from(n2)] = next;
        heap.push(Reverse((c1 + c2, next)));
        next += 1;
        if heap.len() == 1 {
            break;
        }
    }
    let root = heap.pop().map_or(0, |r| r.0.1);
    let mut kraft = 0i64;
    for &(_, s) in &syms {
        let (mut d, mut cur) = (0usize, s);
        while cur != root {
            cur = parent[usize::from(cur)];
            d += 1;
        }
        let l = d.min(MAX_LEN);
        lens[usize::from(s)] = l as u8;
        kraft += 1i64 << (MAX_LEN - l);
    }
    rebalance_kraft(&mut syms, &mut lens, kraft);
    lens
}

/// Rebalance the Kraft sum to `1 << MAX_LEN` after clamping depths above 12 bits.
fn rebalance_kraft(syms: &mut [(u64, u16)], lens: &mut [u8; 256], mut kraft: i64) {
    let target = 1i64 << MAX_LEN;
    if kraft == target {
        return;
    }
    syms.sort_unstable();
    while kraft > target {
        let Some(&(_, s)) = syms
            .iter()
            .find(|&&(_, s)| usize::from(lens[usize::from(s)]) < MAX_LEN)
        else {
            break;
        };
        let l = usize::from(lens[usize::from(s)]);
        kraft -= 1i64 << (MAX_LEN - l - 1);
        lens[usize::from(s)] = (l + 1) as u8;
    }
    while kraft < target {
        let Some(&(_, s)) = syms.iter().rev().find(|&&(_, s)| {
            let l = usize::from(lens[usize::from(s)]);
            l > 1 && kraft + (1i64 << (MAX_LEN - l)) <= target
        }) else {
            break;
        };
        let l = usize::from(lens[usize::from(s)]);
        kraft += 1i64 << (MAX_LEN - l);
        lens[usize::from(s)] = (l - 1) as u8;
    }
}

/// Derive canonical MSB-first codes from symbol code lengths.
fn canonical_codes(lens: &[u8; 256]) -> [u16; 256] {
    let (mut bl_count, mut next, mut code, mut codes) =
        ([0u32; MAX_LEN + 1], [0u32; MAX_LEN + 1], 0u32, [0u16; 256]);
    for &l in lens {
        if (1..=MAX_LEN).contains(&usize::from(l)) {
            bl_count[usize::from(l)] += 1;
        }
    }
    for b in 1..=MAX_LEN {
        code = (code + bl_count[b - 1]) << 1;
        next[b] = code;
    }
    for s in 0..256 {
        let l = usize::from(lens[s]);
        if (1..=MAX_LEN).contains(&l) {
            codes[s] = next[l] as u16;
            next[l] += 1;
        }
    }
    codes
}

/// Encode `src` bytes with a packed 128-byte length-limited canonical Huffman table.
pub fn encode_bytes(src: &[u8]) -> Vec<u8> {
    let mut counts = [0u32; 256];
    for &b in src {
        counts[usize::from(b)] += 1;
    }
    let lens = build_lengths(&counts);
    let codes = canonical_codes(&lens);
    let mut out = Vec::with_capacity(132 + src.len() / 2);
    for i in 0..128 {
        out.push((lens[i * 2] & 0x0F) | ((lens[i * 2 + 1] & 0x0F) << 4));
    }
    let (mut acc, mut bits) = (0u64, 0u32);
    for &b in src {
        let l = u32::from(lens[usize::from(b)]);
        acc = (acc << l) | u64::from(codes[usize::from(b)]);
        bits += l;
        if bits >= 32 {
            bits -= 32;
            out.extend_from_slice(&((acc >> bits) as u32).to_be_bytes());
        }
    }
    while bits >= 8 {
        bits -= 8;
        out.push((acc >> bits) as u8);
    }
    if bits > 0 {
        out.push((acc << (8 - bits)) as u8);
    }
    out.extend_from_slice(&[0u8; 4]);
    out
}

/// Decode `expected_len` bytes using a single-cycle 12-bit L1 decode lookup table.
pub fn decode_bytes(
    data: &[u8],
    expected_len: usize,
    max_output_bytes: usize,
) -> Result<Vec<u8>, MbzError> {
    if expected_len > max_output_bytes {
        return Err(MbzError::LimitExceeded("output exceeds safety limit"));
    }
    if data.len() < 128 {
        return Err(MbzError::CorruptStream("truncated huffman table"));
    }
    let mut lens = [0u8; 256];
    for i in 0..128 {
        lens[i * 2] = data[i] & 0x0F;
        lens[i * 2 + 1] = data[i] >> 4;
    }
    let codes = canonical_codes(&lens);
    let mut lut = [0u16; LUT_SZ];
    for s in 0..256 {
        let l = usize::from(lens[s]);
        if l > MAX_LEN {
            return Err(MbzError::CorruptStream("invalid huffman length"));
        }
        if l > 0 {
            let base = usize::from(codes[s]) << (MAX_LEN - l);
            let slice = lut
                .get_mut(base..base + (1usize << (MAX_LEN - l)))
                .ok_or(MbzError::CorruptStream("huffman overflow"))?;
            slice.fill(((s as u16) << 8) | (l as u16));
        }
    }
    decode_bits(&data[128..], expected_len, &lut)
}

/// Stream-decode `expected_len` symbols from `src` using prebuilt 12-bit `lut`.
fn decode_bits(src: &[u8], expected_len: usize, lut: &[u16; LUT_SZ]) -> Result<Vec<u8>, MbzError> {
    let (mut out, mut pos, mut acc, mut bits) =
        (Vec::with_capacity(expected_len), 0usize, 0u64, 0u32);
    for _ in 0..expected_len {
        while bits < MAX_LEN as u32 && pos < src.len() {
            acc = (acc << 8) | u64::from(src[pos]);
            pos += 1;
            bits += 8;
        }
        if bits < MAX_LEN as u32 {
            acc <<= (MAX_LEN as u32) - bits;
            bits = MAX_LEN as u32;
        }
        let entry = lut[((acc >> (bits - MAX_LEN as u32)) & ((LUT_SZ - 1) as u64)) as usize];
        let l = u32::from(entry & 0xFF);
        if l == 0 || l > bits {
            return Err(MbzError::CorruptStream("invalid huffman code"));
        }
        out.push((entry >> 8) as u8);
        bits -= l;
    }
    Ok(out)
}
