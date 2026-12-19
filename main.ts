// Fastest Bulk IBAN Checksum Validator in Node (make.fun)
// Plain JavaScript in a .ts file: Node 22 strips types, there are none.
//
// One pass over the input Buffer, no per-line strings, no regex, no
// allocation in the hot loop. Per line:
//
//   - Skip spaces; the first two non-space bytes must both be ASCII letters
//     or the answer is "XX INVALID" and the rest of the line is skipped
//     with the native indexOf('\n') memchr. The same skip ends a line as
//     soon as VALID becomes impossible (a letter in the check digits, or
//     punctuation / a non-ASCII byte in the suffix). Any byte >= 128 is
//     simply "bad": it can never match the pattern, and in the first two
//     positions it means XX, so UTF-8 character lengths never need
//     counting. ('[' and '{' are bad too: only A-Z/a-z are letters.)
//
//   - The checksum runs over the suffix (position >= 4) only. Moving the
//     first four characters to the end appends exactly six decimal digits
//     (letter, letter, digit, digit), so the rearranged number is
//     suffix * 10^6 + first4, and 10^6 mod 97 = 27. The running remainder
//     is stepped through a precomputed transition table:
//     TRANS[acc * 36 + v] = (acc * (v < 10 ? 10 : 100) + v) mod 97, where
//     v is the byte's value from VAL (digit 0-9, letter 10-35, either
//     case). One table load per character, no division, no BigInt, and
//     the accumulator can never overflow. Length is checked once at the
//     end of the line (15..34), not per character.
//
//   - Answers are written as bytes into a worst-case-sized uninitialized
//     buffer (11 bytes per input byte: every line is at least its LF, and
//     "CC INVALID\n" is 11 bytes), so there is no grow check in the loop
//     and only the pages actually written are touched. One write loop
//     flushes the result at the end.
import { readdirSync, readFileSync, openSync, writeSync, fchmodSync, closeSync } from 'node:fs';

// VAL[b]: 0-9 digit value, 10-35 letter value (either case), 36 space,
// 37 LF, 255 anything else (punctuation, control, byte >= 128).
const VAL = new Uint8Array(256).fill(255);
for (let d = 0; d < 10; d++) VAL[48 + d] = d;
for (let c = 0; c < 26; c++) { VAL[65 + c] = 10 + c; VAL[97 + c] = 10 + c; }
VAL[32] = 36;
VAL[10] = 37;

// TRANS[acc * 36 + v]: remainder after appending value v to a number whose
// remainder mod 97 is acc (digits append one decimal digit, letters two).
const TRANS = new Uint8Array(97 * 36);
for (let a = 0; a < 97; a++) {
  const a10 = a * 10, a100 = a * 100, row = a * 36;
  for (let v = 0; v < 10; v++) TRANS[row + v] = (a10 + v) % 97;
  for (let v = 10; v < 36; v++) TRANS[row + v] = (a100 + v) % 97;
}

// Locate the single grading input; fall back to stdin -> stdout locally.
let inPath = null;
let outPath = null;
try {
  const names = readdirSync('/input');
  if (names.length > 0) {
    inPath = '/input/' + names[0];
    outPath = '/output/' + names[0].replace(/\.in$/, '') + '.out';
  }
} catch { /* no /input: local fallback */ }

let buf = inPath ? readFileSync(inPath) : readFileSync(0);
let n = buf.length;
// Skip a UTF-8 BOM if present (never in the graded tests).
const start = (n >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) ? 3 : 0;
// Guarantee a trailing LF sentinel so the byte loop never reads past the
// end; graded input already ends every line with LF, so this is cold.
if (n > start && buf[n - 1] !== 10) {
  const padded = Buffer.allocUnsafe(n + 1);
  buf.copy(padded, 0);
  padded[n] = 10;
  buf = padded;
  n++;
}

const outBuf = Buffer.allocUnsafe(11 * n + 11);
const out = new Uint8Array(outBuf.buffer, outBuf.byteOffset, 11 * n + 11);
let o = 0;

let i = start;
while (i < n) {
  // First non-space byte.
  let b = buf[i];
  while (b === 32) b = buf[++i];
  if (b === 10) { // empty or spaces-only line
    i++;
    out[o] = 88; out[o + 1] = 88; out[o + 2] = 32;
    out[o + 3] = 73; out[o + 4] = 78; out[o + 5] = 86; out[o + 6] = 65;
    out[o + 7] = 76; out[o + 8] = 73; out[o + 9] = 68; out[o + 10] = 10;
    o += 11;
    continue;
  }
  const v0 = VAL[b];
  if (v0 < 10 || v0 >= 36) { // first char not an ASCII letter -> XX INVALID
    i = buf.indexOf(10, i) + 1;
    out[o] = 88; out[o + 1] = 88; out[o + 2] = 32;
    out[o + 3] = 73; out[o + 4] = 78; out[o + 5] = 86; out[o + 6] = 65;
    out[o + 7] = 76; out[o + 8] = 73; out[o + 9] = 68; out[o + 10] = 10;
    o += 11;
    continue;
  }
  i++;
  b = buf[i];
  while (b === 32) b = buf[++i];
  const v1 = VAL[b];
  if (v1 < 10 || v1 >= 36) { // second char not an ASCII letter -> XX INVALID
    if (b !== 10) i = buf.indexOf(10, i);
    i++;
    out[o] = 88; out[o + 1] = 88; out[o + 2] = 32;
    out[o + 3] = 73; out[o + 4] = 78; out[o + 5] = 86; out[o + 6] = 65;
    out[o + 7] = 76; out[o + 8] = 73; out[o + 9] = 68; out[o + 10] = 10;
    o += 11;
    continue;
  }
  const c0 = v0 + 55; // upper-case CC bytes ('A' = 10 + 55)
  const c1 = v1 + 55;
  i++;

  // Check digits at positions 2 and 3 (any pair 00-99 may pass).
  b = buf[i];
  while (b === 32) b = buf[++i];
  const d2 = VAL[b];
  let ok = d2 < 10;
  let d3 = 0;
  if (ok) {
    i++;
    b = buf[i];
    while (b === 32) b = buf[++i];
    d3 = VAL[b];
    ok = d3 < 10;
    if (ok) i++;
  }

  let valid = false;
  if (ok) {
    // Suffix: step the remainder through TRANS; spaces are skipped.
    let acc = 0;
    let len = 4;
    for (;;) {
      const v = VAL[buf[i++]];
      if (v < 36) {
        acc = TRANS[acc * 36 + v];
        len++;
      } else if (v === 36) {
        continue; // space
      } else if (v === 37) {
        break; // LF: line complete
      } else {
        ok = false; // punctuation / non-ASCII: can never be VALID
        i = buf.indexOf(10, i) + 1;
        break;
      }
    }
    if (ok && len >= 15 && len <= 34) {
      const first4 = ((v0 * 100 + v1) * 10 + d2) * 10 + d3;
      valid = (acc * 27 + first4) % 97 === 1;
    }
  } else {
    if (b !== 10) i = buf.indexOf(10, i);
    i++;
  }

  out[o] = c0; out[o + 1] = c1; out[o + 2] = 32;
  if (valid) {
    out[o + 3] = 86; out[o + 4] = 65; out[o + 5] = 76; out[o + 6] = 73;
    out[o + 7] = 68; out[o + 8] = 10;
    o += 9;
  } else {
    out[o + 3] = 73; out[o + 4] = 78; out[o + 5] = 86; out[o + 6] = 65;
    out[o + 7] = 76; out[o + 8] = 73; out[o + 9] = 68; out[o + 10] = 10;
    o += 11;
  }
}

if (outPath) {
  const fd = openSync(outPath, 'w', 0o644);
  fchmodSync(fd, 0o644); // 0644 even if the file already existed
  let written = 0;
  while (written < o) written += writeSync(fd, out, written, o - written);
  closeSync(fd);
} else {
  let written = 0;
  while (written < o) written += writeSync(1, out, written, o - written);
}
