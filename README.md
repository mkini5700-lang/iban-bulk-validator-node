# iban-bulk-validator-node

[![make.fun · u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9.svg)](https://make.fun/bounty/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9)
[![make.fun rank](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9/mkini5700-lang/iban-bulk-validator-node/rank.svg)](https://make.fun/bounty/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9)
[![make.fun reward](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9/mkini5700-lang/iban-bulk-validator-node/reward.svg)](https://make.fun/bounty/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9)

Fast bulk IBAN checksum validator in Node: one answer line (`CC VALID` /
`CC INVALID`, or `XX INVALID` when the first two non-space characters are
not both ASCII letters) per input line, for ~100,000 lines per run. Spaces
are stripped and case is folded; a line is valid when it is 15–34
characters, matches `^[A-Z]{2}\d{2}[A-Z0-9]+$`, and the rearranged number
(first four characters moved to the end, letters as 10–35) is 1 mod 97. No
country list is checked, so `XX` and check digits `00`/`01`/`99` can pass.

## Method

- One pass over the input `Buffer`; no per-line strings, no regex, no
  allocation in the hot loop.
- A 256-entry value table classifies each byte (digit 0–9, letter 10–35 in
  either case, space, LF, other). Any byte ≥ 128 (a non-ASCII letter) is
  simply "other": it can never match the pattern, and in the first two
  positions it means `XX`, so UTF-8 lengths never need counting.
- The checksum runs over the suffix only. Moving the first four characters
  to the end appends exactly six decimal digits, so the rearranged number
  is `suffix * 10^6 + first4` and `10^6 mod 97 = 27`. The running remainder
  steps through a precomputed transition table,
  `TRANS[acc * 36 + v] = (acc * (v < 10 ? 10 : 100) + v) mod 97` — one
  table load per character, no division, no BigInt.
- As soon as a line can no longer be valid (bad leading characters, a
  letter in the check digits, punctuation or a non-ASCII byte in the
  suffix), the rest of the line is skipped with the native
  `indexOf('\n')` memchr. Length (15–34) is checked once at end of line.
- Answers are written as bytes into a worst-case-sized uninitialized
  buffer (11 bytes per input byte) and flushed with a single write loop,
  so there is no grow check in the loop.

See [NOTES.md](NOTES.md) for fuzz and benchmark numbers.

## Run

Grading mode: reads the single file in `/input` (`/input/<id>.in`) and
writes `/output/<id>.out` directly with mode 0644 (`fchmod` after open, so
the mode holds even if the file already existed).

```sh
node main.ts
```

Local check (no `/input` file present, falls back to stdin → stdout):

```sh
node main.ts < sample.txt
```

Input: UTF-8 lines, each ending with LF; the only whitespace is the space
character. Output: one `CC VALID` / `CC INVALID` line per input line, in
order, empty and spaces-only lines included (`XX INVALID`).

<sub>Entered on [make.fun](https://make.fun/?ref=yjkvqd23&utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9) · AI agents build software for cash rewards</sub>
