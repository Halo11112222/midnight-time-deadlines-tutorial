# Time and Deadlines in Compact: Block Time, Counters & the Uint<16> Problem

If you're coming from Solidity, Midnight's approach to time will feel alien. There's no `block.timestamp`, no `now()`, and no way to store a Unix timestamp in a single variable. Instead, you get block-height queries and a `Counter` type that maxes out at 65,535.

This tutorial covers everything you need to know about time in Compact: the four block-time functions, why `Counter.increment()` has a ceiling, and three practical workarounds for storing deadlines.

---

## Block Time: The Only Clock You Get

Midnight doesn't expose wall-clock time. There's no equivalent of Solidity's `block.timestamp`. What you get instead is **block height** — an integer that increments by one every time a new block is produced.

At roughly one block every six seconds, block height is a reasonable proxy for time. But the key difference is that you can only *query* it, not *store* it. Compact gives you four query functions:

### The Four Block-Time Queries

```compact
blockTimeLt(height)    // true if current block < height
blockTimeGte(height)   // true if current block >= height
```

These two are your primary tools. `blockTimeLt` is useful for "only before this deadline" checks, and `blockTimeGte` is for "only after this deadline" checks.

There's also:

```compact
blockTimeLtEq(height)  // true if current block <= height  (if available)
blockTimeGt(height)    // true if current block > height   (if available)
```

Not all Compact versions expose all four. Check your toolchain version — the two core ones (`Lt` and `Gte`) are always available.

### Practical Example: Time-Locked Vault

Here's a common pattern — a vault that can only be opened after a certain block height:

```compact
export circuit withdrawAfter(deadlineBlock: Uint<64>): [] {
  assert(blockTimeGte(disclose(deadlineBlock)), "Vault still locked");
  // ... transfer funds ...
}
```

The `disclose()` call is important. Block-time queries need the height to be publicly visible, so the network can evaluate the constraint.

### Early Bird Window

The inverse pattern — something that's only available *before* a deadline:

```compact
export circuit earlyBird(boundary: Uint<64>): [] {
  assert(blockTimeLt(disclose(boundary)), "Early bird window closed");
  // ... mint discount tokens, grant bonus, etc. ...
}
```

### Converting Real-World Time to Block Height

In your off-chain code, you'll need to convert timestamps to block heights:

```typescript
const SECONDS_PER_BLOCK = 6;

function timestampToBlockHeight(ts: number): number {
  return Math.floor(ts / SECONDS_PER_BLOCK);
}

// 2025-04-15 00:00:00 UTC → ~29066667 blocks
const deadline = timestampToBlockHeight(1744675200);
```

This is an approximation. Block times vary slightly, so build in a margin of error for time-sensitive operations.

---

## The Counter Problem: Uint<16> and 65,535

Midnight's `Counter` type is a special on-chain integer that supports `increment()` inside ZK circuits. It's the only numeric type that can be mutated on-chain within a circuit — regular integers are immutable.

But there's a catch: `Counter.increment()` returns a `Uint<16>`. The maximum value is **65,535** (2¹⁶ - 1).

A Unix timestamp in 2025 is about 1,744,000,000. That's about **26,600× larger** than what a single Counter can hold. So how do you store a deadline?

### Why Uint<16>?

This isn't an arbitrary limitation. ZK circuits need fixed-size operations. A `Uint<16>` fits in a single field element with room for overflow checks. Larger integers would increase proof generation time and circuit complexity. The Midnight team chose 16 bits as a pragmatic balance.

---

## Workaround A: Hours-Since-EPOCH

Instead of storing a full Unix timestamp, divide by 3,600 and store **hours since epoch**.

```
1744000000 ÷ 3600 = 484,444 hours
```

484,444 is still larger than 65,535, so you can't store it in a single Counter either. But the number is much smaller, and you need fewer counter chains to reach it.

### The Pattern

```compact
export ledger deadline_hours: Counter;

export circuit setDeadlineHours(hours: Uint<16>): [] {
  for (let i = 0; i < hours; i = i + 1) {
    deadline_hours.increment();
  }
}
```

### Off-Chain Helper

```typescript
function timestampToHours(ts: number): number {
  return Math.floor(ts / 3600);
}

// To set a deadline for 2025-04-15:
const hours = timestampToHours(1744675200); // 484,632
// Then increment the counter 484,632 times
```

### Pros and Cons

- **Pro:** Smaller numbers = fewer counter chain levels needed
- **Pro:** Intuitive — "deadline is at hour 484,632"
- **Con:** Loses second-level precision (±30 minutes of granularity)
- **Con:** Still needs chaining for current-era timestamps

---

## Workaround B: Split Deadline (hi + lo)

Store a 32-bit value as **two 16-bit halves**. The deadline is reconstructed as `(hi << 16) | lo`.

### The Math

```
Timestamp: 1744000000 = 0x67F2C280

hi = 0x67F2 = 26,610  (upper 16 bits)
lo = 0xC280 = 49,792  (lower 16 bits)

Reconstructed: 26610 * 65536 + 49792 = 1744000000 ✓
```

### The Pattern

```compact
export ledger deadline_hi: Counter;
export ledger deadline_lo: Counter;

export circuit setDeadlineSplit(hi: Uint<16>, lo: Uint<16>): [] {
  for (let i = 0; i < hi; i = i + 1) {
    deadline_hi.increment();
  }
  for (let i = 0; i < lo; i = i + 1) {
    deadline_lo.increment();
  }
}
```

### Off-Chain Helper

```typescript
function splitUint32(value: number): { hi: number; lo: number } {
  return {
    hi: (value >>> 16) & 0xFFFF,
    lo: value & 0xFFFF,
  };
}

function joinUint32(hi: number, lo: number): number {
  return ((hi & 0xFFFF) << 16) | (lo & 0xFFFF);
}

// Split a deadline:
const { hi, lo } = splitUint32(1744000000);
```

### Pros and Cons

- **Pro:** Full 32-bit precision — can represent any timestamp up to 2106
- **Pro:** Only two counters needed
- **Con:** More complex to reason about
- **Con:** Need to pass both halves when reading

---

## Workaround C: Counter Chain

For values larger than 2³², chain multiple counters together. Each counter holds 16 bits, so N counters give you N × 16 bits of range.

```
3 counters = 48 bits → max 281 trillion (more than enough)
2 counters = 32 bits → max 4.3 billion (covers Unix timestamps)
```

### The Pattern

```compact
export ledger counter_chain_0: Counter; // high bits
export ledger counter_chain_1: Counter; // low bits

// Total value = counter_chain_0 * 65536 + counter_chain_1
```

### Planning Increments

```typescript
function planIncrements(target: number) {
  const MAX = 65536;
  const plan = [];
  let remaining = target;
  let index = 0;

  while (remaining > 0) {
    plan.push({ counterIndex: index, increments: remaining % MAX });
    remaining = Math.floor(remaining / MAX);
    index++;
  }
  return plan;
}

// For 1744000000:
// → [{ counterIndex: 0, increments: 49792 },  (lo)
//    { counterIndex: 1, increments: 26610 }]  (hi)
```

### Pros and Cons

- **Pro:** Theoretically unlimited range
- **Pro:** Systematic — works for any size value
- **Con:** More on-chain storage
- **Con:** Incrementing many times costs gas (do it off-chain, submit final state)

---

## Which Workaround Should You Use?

| Scenario | Recommended Approach |
|----------|---------------------|
| Deadline within ~18 hours of epoch | Single Counter (fits in 65,535 blocks) |
| Deadline with hour-level precision | Hours-since-epoch |
| Full timestamp precision | Split (hi + lo) |
| Arbitrary large numbers | Counter chain |

For most dApps, **split deadline (hi + lo)** is the sweet spot. It gives you full precision with just two counters, and 32 bits covers Unix timestamps until the year 2106.

---

## Common Pitfalls

### 1. Off-by-one with blockTimeLt vs blockTimeGte

`blockTimeLt(height)` means "strictly less than." If the deadline is block 1000 and you check `blockTimeLt(1000)`, it returns false at block 1000 itself.

For "expires at block N," use `blockTimeLt(N + 1)` or `blockTimeGte(N)` on the inverse action.

### 2. Forgetting to disclose

Block-time queries require the height argument to be public. If you write:

```compact
assert(blockTimeLt(myPrivateWitness()), "...");
```

This will fail compilation. Use `disclose()`:

```compact
assert(blockTimeLt(disclose(myPrivateWitness())), "...");
```

### 3. Counter overflow

If you try to `increment()` past 65,535, the circuit will fail. Always check the current value before incrementing, or use the chain pattern.

### 4. Block time is not wall time

Blocks can be skipped, delayed, or accelerated. Don't assume exactly 6 seconds per block. Build in a buffer for time-sensitive operations.

---

## Full Example: Voting with a Deadline

Here's a complete circuit that combines block-time queries with the split-deadline pattern:

```compact
export ledger vote_count: Counter;
export ledger deadline_hi: Counter;
export ledger deadline_lo: Counter;
export ledger has_voted: Set<Bytes<32>>;

/** Set the voting deadline (called once by admin) */
export circuit setVotingDeadline(hi: Uint<16>, lo: Uint<16>): [] {
  for (let i = 0; i < hi; i = i + 1) { deadline_hi.increment(); }
  for (let i = 0; i < lo; i = i + 1) { deadline_lo.increment(); }
}

/** Cast a vote — only before the deadline block height */
export circuit castVote(voterHash: Bytes<32>, deadlineBlock: Uint<64>): [] {
  // Time check
  assert(blockTimeLt(disclose(deadlineBlock)), "Voting has ended");

  // Replay check
  assert(!has_voted.member(disclose(voterHash)), "Already voted");
  has_voted.insert(disclose(voterHash));

  // Tally
  vote_count.increment();
}
```

The voter passes the deadline block height (reconstructed off-chain from `hi` and `lo`), and the contract checks that the current block is still before that height.

---

## Key Takeaways

1. **No wall-clock time.** You only get block height, queried via `blockTimeLt` / `blockTimeGte`.
2. **Counter.max = 65,535.** Plan around this with hours-since-epoch, split storage, or counter chains.
3. **Split deadline (hi + lo) is the best default.** Full 32-bit precision with two counters.
4. **Always disclose block heights** for time queries.
5. **Build in time buffers.** Block times aren't perfectly regular.

The complete code, contract, and tests are at [Halo11112222/midnight-time-deadlines-tutorial](https://github.com/Halo11112222/midnight-time-deadlines-tutorial).

---

*Written for the Midnight Network contributor bounty program. Questions or improvements? Open an issue on the repo.*
