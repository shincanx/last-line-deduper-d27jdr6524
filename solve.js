"use strict";
// Last-Line Deduper: keep each distinct line once, at its last occurrence,
// in the order of those last occurrences, byte-exactly.
//
// Method: walk the input buffer backwards line by line. The first time a
// line is met on this walk is its last occurrence, so kept lines are copied
// into a compacted suffix of the same buffer (each kept line is placed just
// before the previously kept suffix), which leaves the answer contiguous at
// the end of the buffer with no second output allocation and no per-line
// write calls. Lines of one or two bytes are remembered in a direct bitmap.
// Longer lines go into a custom open-addressing hash table whose 32-bit
// slots pack the kept line's position in the compacted suffix, its length
// (capped at 15) and a few hash-tag bits. The hash samples the first, last
// and three middle four-byte words of a line: first+last alone cluster
// badly on identifier-style lines that share a long prefix and a short
// suffix. A tag match is always verified byte-exactly against the kept
// copy, so hash collisions (including the crafted ones) only cost a probe,
// never correctness. A probe run of 256 grows and rehashes the table, which
// keeps even an all-distinct file from ever filling it.
//
// Only LF separates lines; every other byte (BOM, U+2028, blanks, tabs) is
// ordinary line content because nothing is ever decoded to a string.
const { readdirSync, readFileSync, writeFileSync } = require("node:fs");

// Hash of one line, used only when rehashing after the table grows. The
// main loop inlines the same computation.
function hashLine(b, u32, s, end, len) {
  let wi = s >> 2;
  let sh = (s & 3) << 3;
  let keyA = sh ? (u32[wi] >>> sh) | (u32[wi + 1] << (32 - sh)) : u32[wi];
  keyA &= len < 4 ? (1 << (len << 3)) - 1 : -1;
  let keyB = 0;
  if (len > 4) {
    const p = len <= 8 ? s + 4 : end - 4;
    wi = p >> 2;
    sh = (p & 3) << 3;
    keyB = sh ? (u32[wi] >>> sh) | (u32[wi + 1] << (32 - sh)) : u32[wi];
    keyB &= len >= 8 ? -1 : (1 << ((len - 4) << 3)) - 1;
    if (len > 8) {
      const span = len - 4;
      let q = s + (span >> 2);
      let wj = q >> 2;
      let sj = (q & 3) << 3;
      let mid = sj ? (u32[wj] >>> sj) | (u32[wj + 1] << (32 - sj)) : u32[wj];
      keyB ^= (mid << 7) | (mid >>> 25);
      q = s + (span >> 1);
      wj = q >> 2;
      sj = (q & 3) << 3;
      mid = sj ? (u32[wj] >>> sj) | (u32[wj + 1] << (32 - sj)) : u32[wj];
      keyB ^= (mid << 14) | (mid >>> 18);
      q = s + ((span * 3) >> 2);
      wj = q >> 2;
      sj = (q & 3) << 3;
      mid = sj ? (u32[wj] >>> sj) | (u32[wj + 1] << (32 - sj)) : u32[wj];
      keyB ^= (mid << 21) | (mid >>> 11);
    }
  }
  return Math.imul(keyA ^ (keyB << 1) ^ len, 2654435761);
}

// Double the table and reinsert every occupied slot. Slot values (kept
// position, capped length, tag) carry over unchanged.
function grow(table, cap, b, u32, destBits, destMask) {
  const next = new Int32Array(cap * 2);
  const mask = cap * 2 - 1;
  const idxShift = Math.clz32(cap);
  for (let i = 0; i < cap; i++) {
    const v = table[i];
    if (v === 0) continue;
    const dest = (v & destMask) - 1;
    let len = (v >>> destBits) & 15;
    if (len === 15) {
      while (b[dest + len] !== 10) len++;
    }
    const h = hashLine(b, u32, dest, dest + len, len);
    let idx = h >>> idxShift;
    while (next[idx] !== 0) idx = (idx + 1) & mask;
    next[idx] = v;
  }
  return next;
}

// Compact the kept lines into the suffix of buf; return its start offset.
function solve(buf, n, capShift) {
  const b = buf;
  const u32 = new Uint32Array(buf.buffer, buf.byteOffset, (n + 16) >> 2);
  let cap = 1 << capShift;
  let mask = cap - 1;
  let idxShift = 32 - capShift;
  let table = new Int32Array(cap);
  const seen2 = new Uint8Array(65792);
  const destBits = 32 - Math.clz32(n);
  const destMask = (1 << destBits) - 1;
  const tagMask = (1 << (32 - destBits - 4)) - 1;
  let w = n;
  let end = n - 1;
  while (end > 0) {
    let s = end - 1;
    while (s >= 0 && b[s] !== 10) s--;
    s++;
    const len = end - s;
    let wi = s >> 2;
    let sh = (s & 3) << 3;
    let keyA = sh ? (u32[wi] >>> sh) | (u32[wi + 1] << (32 - sh)) : u32[wi];
    const maskA = len < 4 ? (1 << (len << 3)) - 1 : -1;
    keyA &= maskA;
    if (len <= 2) {
      const di = len === 1 ? keyA : 256 + keyA;
      if (!seen2[di]) {
        seen2[di] = 1;
        const dest = w - len - 1;
        if (dest !== s) { let dp = dest + len + 1; let sp = s + len + 1; do { b[--dp] = b[--sp]; } while (dp > dest); }
        w = dest;
      }
      end = s - 1;
      continue;
    }
    let keyB = 0;
    let maskB = 0;
    if (len > 4) {
      const p = len <= 8 ? s + 4 : end - 4;
      wi = p >> 2;
      sh = (p & 3) << 3;
      keyB = sh ? (u32[wi] >>> sh) | (u32[wi + 1] << (32 - sh)) : u32[wi];
      maskB = len >= 8 ? -1 : (1 << ((len - 4) << 3)) - 1;
      keyB &= maskB;
      if (len > 8) {
        const span = len - 4;
        let q = s + (span >> 2);
        let wj = q >> 2;
        let sj = (q & 3) << 3;
        let mid = sj ? (u32[wj] >>> sj) | (u32[wj + 1] << (32 - sj)) : u32[wj];
        keyB ^= (mid << 7) | (mid >>> 25);
        q = s + (span >> 1);
        wj = q >> 2;
        sj = (q & 3) << 3;
        mid = sj ? (u32[wj] >>> sj) | (u32[wj + 1] << (32 - sj)) : u32[wj];
        keyB ^= (mid << 14) | (mid >>> 18);
        q = s + ((span * 3) >> 2);
        wj = q >> 2;
        sj = (q & 3) << 3;
        mid = sj ? (u32[wj] >>> sj) | (u32[wj + 1] << (32 - sj)) : u32[wj];
        keyB ^= (mid << 21) | (mid >>> 11);
      }
    }
    const h = Math.imul(keyA ^ (keyB << 1) ^ len, 2654435761);
    let idx = h >>> idxShift;
    const meta = (((h >>> 8) & tagMask) << 4) | (len < 15 ? len : 15);
    let probes = 0;
    for (;;) {
      const v = table[idx];
      if (v === 0) {
        const dest = w - len - 1;
        if (dest !== s) { let dp = dest + len + 1; let sp = s + len + 1; do { b[--dp] = b[--sp]; } while (dp > dest); }
        table[idx] = (dest + 1) | (meta << destBits);
        w = dest;
        break;
      }
      if ((v >>> destBits) === meta) {
        const dest = (v & destMask) - 1;
        let equal = false;
        if (len <= 8) {
          let wj = dest >> 2;
          let sj = (dest & 3) << 3;
          const a2 = (sj ? (u32[wj] >>> sj) | (u32[wj + 1] << (32 - sj)) : u32[wj]) & maskA;
          if (a2 === keyA) {
            if (len <= 4) {
              equal = true;
            } else {
              const q = dest + 4;
              wj = q >> 2;
              sj = (q & 3) << 3;
              const b2 = (sj ? (u32[wj] >>> sj) | (u32[wj + 1] << (32 - sj)) : u32[wj]) & maskB;
              equal = b2 === keyB;
            }
          }
        } else if (b[dest + len] === 10) {
          equal = true;
          let j = 0;
          while (j + 4 <= len) {
            const p1 = s + j, p2 = dest + j;
            const w1 = p1 >> 2, s1 = (p1 & 3) << 3;
            const w2 = p2 >> 2, s2 = (p2 & 3) << 3;
            const v1 = (s1 ? (u32[w1] >>> s1) | (u32[w1 + 1] << (32 - s1)) : u32[w1]) | 0;
            const v2 = (s2 ? (u32[w2] >>> s2) | (u32[w2 + 1] << (32 - s2)) : u32[w2]) | 0;
            if (v1 !== v2) { equal = false; break; }
            j += 4;
          }
          if (equal) {
            while (j < len) {
              if (b[dest + j] !== b[s + j]) { equal = false; break; }
              j++;
            }
          }
        }
        if (equal) break;
      }
      idx = (idx + 1) & mask;
      if (++probes === 256) {
        table = grow(table, cap, b, u32, destBits, destMask);
        cap *= 2;
        mask = cap - 1;
        idxShift--;
        idx = h >>> idxShift;
        probes = 0;
      }
    }
    end = s - 1;
  }
  return w;
}

// Size the table from a sampled line count: three 4 KiB slices (start,
// middle, end) give a good estimate without scanning the whole file first.
function estimateCapShift(b, n) {
  if (n < 262144) {
    const shift = 32 - Math.clz32(n) - 3;
    return shift < 10 ? 10 : shift;
  }
  let lf = 0;
  const chunk = 4096;
  for (let base = 0; base < 3; base++) {
    const start = base === 0 ? 0 : base === 1 ? n >> 1 : n - chunk;
    for (let i = start; i < start + chunk; i++) if (b[i] === 10) lf++;
  }
  const estLines = (n * lf) / (chunk * 3);
  let shift = 17;
  while (shift < 21 && (1 << shift) < estLines * 0.65) shift++;
  return shift;
}

const inDir = process.env.MAKEFUN_INPUT_DIR || "/input";
const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
const name = readdirSync(inDir)[0];
const orig = readFileSync(inDir + "/" + name);
const n = orig.length;
const outName = name.endsWith(".in") ? name.slice(0, -3) + ".out" : name + ".out";
if (n === 0 || orig.indexOf(10) === n - 1) {
  // A single line is its own answer; write it back untouched.
  writeFileSync(outDir + "/" + outName, orig);
} else {
  const buf = Buffer.allocUnsafe(n + 16);
  buf.set(orig);
  const w = solve(buf, n, estimateCapShift(buf, n));
  writeFileSync(outDir + "/" + outName, buf.subarray(w, n));
}
