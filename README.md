# Time and Deadlines in Midnight Compact

A tutorial on handling time in Compact — Midnight's ZK smart contract language. Covers the block-time query functions, the `Counter.increment()` Uint<16> limitation, and three practical workarounds for storing deadlines.

## What You'll Learn

- How `blockTimeLt` and `blockTimeGte` work (the only time primitives in Compact)
- Why `Counter.increment()` returns `Uint<16>` (max 65,535) and what that means for timestamps
- Three workarounds: hours-since-epoch, split (hi + lo), and counter chains
- Common pitfalls: disclose requirements, off-by-one errors, block time ≠ wall time

## Quick Start

```bash
npm install
npm test
```

## Project Structure

```
contracts/
  time-deadlines.compact  — Compact contract demonstrating all three workarounds
src/
  time-utils.ts           — TypeScript helpers for timestamp ↔ block height conversion
tests/
  time.test.ts            — Test suite for time utilities
tutorial/
  article.md              — Full written tutorial (~3,000 words)
```

## Workarounds at a Glance

| Approach | Range | Counters Needed | Precision |
|----------|-------|----------------|-----------|
| Hours-since-epoch | ~18 hours (single counter) | 1 | ±30 min |
| Split (hi + lo) | Up to year 2106 | 2 | Full seconds |
| Counter chain | Unlimited | N | Full seconds |

## License

MIT
