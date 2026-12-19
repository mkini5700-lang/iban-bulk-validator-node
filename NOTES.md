# Notes

## Design

`main.ts` is plain JavaScript (no type annotations to strip), Node stdlib
only (`node:fs`), no network, no dependencies.

- Byte loop over the input `Buffer` with a 256-entry value table
  (digit 0–9, letter 10–35 either case, space, LF, other=255). Bytes ≥ 128
  are "other": a non-ASCII letter can never match the pattern and in the
  first two positions means `XX`, so UTF-8 character counting is never
  needed. `[`/`{`/backtick are "other", not letters.
- Checksum over the suffix only: rearranged number =
  `suffix * 10^6 + first4`, `10^6 mod 97 = 27`, so the final check is
  `(acc * 27 + first4) % 97 === 1` where `acc` is the suffix remainder.
  `acc` steps through a precomputed transition table
  `TRANS[acc * 36 + v]` (one load per character, no division/BigInt, no
  overflow possible). Length 15–34 is checked once at end of line.
- Fast skip: once a line cannot be valid (leading characters not both
  ASCII letters, letter in check digits, punctuation/non-ASCII in the
  suffix), the rest of the line is skipped with native `indexOf('\n')`.
  A pattern-valid but over-long line (35–70 chars in the tests) is scanned
  to its LF and rejected by the end-of-line length check; benchmarking
  showed a per-character `len > 34` branch cost more than it saved at
  these lengths.
- Output: bytes written into `Buffer.allocUnsafe(11 * n + 11)` (worst case
  `CC INVALID\n` per input byte, since every line is at least its LF), so
  no grow check in the loop and untouched pages are never faulted in.
  Written directly to `/output/<id>.out` with `openSync(..., 0o644)` +
  `fchmodSync(fd, 0o644)` + one write loop — direct write instead of
  temp-file-plus-rename for speed; the mode is guaranteed 0644 even if
  the output file already existed (verified locally with a pre-existing
  0600 file). Stdin→stdout fallback only when `/input` has no file.
- A leading UTF-8 BOM is skipped and a missing final LF is tolerated
  (cold paths; graded input has neither issue).

## Verification (local, Node v24; grader is Node 22)

- Brief example: `GB VALID / DE INVALID / XX INVALID` exactly.
- 40 hand-built edge cases, all matching hand-computed labels: lower/mixed
  case, extra/leading/trailing spaces, `XX` valid, check digits
  00/01/02/97/98/99 valid, exactly 15 and 34 valid, checksum-passing 14
  and 35 invalid, letter in check digits, dashes, punctuation at end
  (anchored pattern), `[`/`{`/backtick leading or second, empty line,
  spaces-only, digit first/second, non-ASCII first/second/inside
  (é, Ω), one letter, two letters, letter+dash, dash+letter.
- Fuzz vs an independent reference (brief written out: strip spaces,
  `toUpperCase`, regex, `BigInt` mod 97), seeded generator covering valid
  (compact/groups-of-4/spaces-anywhere/lower/mixed, letters in suffix,
  special check digits, XX), one-error, checksum-passing wrong lengths
  (13–16, 33–36, 35–70), letter-in-check-digits, ASCII punctuation,
  non-ASCII inside, <2 leading letters (digit/punct/non-ASCII first or
  second, empty, spaces-only, one letter, digits only), and junk:
  400,000 lines (seed 20261219) + 400,000 lines (seed 777001) +
  10 mixes × 100,000 lines = 1.8M lines, **0 mismatches**.
  (One early generator bug — `ß`, whose upper case expands to `SS` and
  which the brief guarantees never appears — was fixed in the generator;
  the validator's `INVALID` for it is the brief-correct answer.)
- Grading path simulated with a real `/input/f01.in`: output byte-identical
  to expected, mode 0644. Empty input → empty output; `\n\n` → two
  `XX INVALID` lines; missing final LF still answers the last line.

## Benchmarks (local machine, shared/throttled CPU — grader numbers differ)

Median CPU time (user+sys of the child, Node startup included), 11 runs,
100,000 lines per mix, file stdin→file stdout. "Reference-style" is a local
reimplementation of the described reference (one pass over bytes, spaces
skipped, a–z upper-cased as they come, running number reduced mod 97 past
10^7, no fast-skip, same input discovery). "Null" is an empty program.

| mix          | final | reference-style | null  |
|--------------|------:|----------------:|------:|
| mixed        | 199.4 | 223.8           | 132.0 |
| mostlyvalid  | 201.0 | 204.9           | 129.7 |
| layouts      | 196.6 | 213.5           | 133.7 |
| letters      | 199.7 | 218.4           | 133.4 |
| xxheavy      | 193.9 | 197.5           | 134.4 |
| longlines    | 209.3 | 229.8           | 133.2 |
| checkdigits  | 198.2 | 205.1           | 140.7 |
| lengths      | 203.1 | 202.7           | 130.1 |
| oddchars     | 193.8 | 205.9           | 133.5 |
| singleerrors | 200.7 | 210.7           | 131.9 |
| **total**    | **1995.6** | **2112.3** | **1332.6** |

Net of null: final 663 ms vs reference-style 780 ms over the 10 mixes —
about 15% less work locally, ahead on 9 of 10 mixes (lengths is a tie).
Absolute local numbers are inflated by a very slow Node startup here
(null ≈ 133 ms CPU vs ≈ 97 ms on the graders) and shared-CPU noise
(±5 ms per cell); treat the ratio, not the milliseconds, as the signal.

Variants measured and rejected on the way (6 mixes, median CPU):
deferred-float accumulator with mod-97 past 9e13 (the first version;
~10% slower than the transition table), branchless MUL/ADD/INC tables,
per-byte transition table `TRANS[(acc<<8)|byte]` (24 KB, cache pressure),
digit-pair transitions, latin1-string `charCodeAt` loop, plain JS arrays
instead of typed arrays, `indexOf` line-end pre-scan per line, wrapping
the loop in a function. Kept: transition table, `indexOf` fast-skip,
worst-case `allocUnsafe` output with no grow check, end-of-line length
check, direct `Buffer` byte access, value table also used for the two
leading letters and check digits (no separate upper-case table).
