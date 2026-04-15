/**
 * Time utilities for Midnight Compact contracts.
 *
 * Midnight doesn't have wall-clock timestamps — only block height.
 * This module provides helpers for converting between real-world time
 * and the patterns Compact can work with.
 */

/** Unix timestamp (seconds since epoch) */
export type UnixTimestamp = number;

/** Block height on Midnight */
export type BlockHeight = number;

/**
 * Midnight averages roughly 1 block per 6 seconds.
 * This is an approximation — actual times vary.
 */
const SECONDS_PER_BLOCK = 6;

/**
 * Convert a Unix timestamp to an approximate block height.
 */
export function timestampToBlockHeight(ts: UnixTimestamp): BlockHeight {
  return Math.floor(ts / SECONDS_PER_BLOCK);
}

/**
 * Convert a block height to an approximate Unix timestamp.
 */
export function blockHeightToTimestamp(height: BlockHeight): UnixTimestamp {
  return height * SECONDS_PER_BLOCK;
}

/**
 * Convert a Unix timestamp to "hours since epoch".
 * Fits in smaller integer ranges (useful for Counter pattern).
 *
 * Example: 1744000000 / 3600 = 484444 hours
 */
export function timestampToHours(ts: UnixTimestamp): number {
  return Math.floor(ts / 3600);
}

/**
 * Convert hours-since-epoch back to a Unix timestamp.
 */
export function hoursToTimestamp(hours: number): UnixTimestamp {
  return hours * 3600;
}

/**
 * Split a 32-bit value into high and low 16-bit halves.
 * Used for the "deadline_hi + deadline_lo" pattern.
 *
 * @param value  A number up to 2^32 - 1
 * @returns      { hi: upper 16 bits, lo: lower 16 bits }
 */
export function splitUint32(value: number): { hi: number; lo: number } {
  if (value < 0 || value > 0xFFFFFFFF) {
    throw new Error(`Value ${value} out of Uint32 range`);
  }
  return {
    hi: (value >>> 16) & 0xFFFF,
    lo: value & 0xFFFF,
  };
}

/**
 * Reconstruct a 32-bit value from hi and lo halves.
 */
export function joinUint32(hi: number, lo: number): number {
  return ((hi & 0xFFFF) << 16) | (lo & 0xFFFF);
}

/**
 * Compute how many Counter increments are needed to reach a target.
 *
 * Counter.increment() returns Uint<16> with max value 65,535.
 * If target > 65,535, you need multiple counters.
 *
 * @returns  Array of { counterIndex, increments } — how to chain counters
 */
export function planIncrements(target: number): { counterIndex: number; increments: number }[] {
  const MAX = 65536; // 2^16
  const plan: { counterIndex: number; increments: number }[] = [];
  let remaining = target;
  let index = 0;

  while (remaining > 0) {
    const chunk = remaining % MAX;
    plan.push({ counterIndex: index, increments: chunk });
    remaining = Math.floor(remaining / MAX);
    index++;
  }

  return plan;
}

/**
 * Generate a block height for N hours from now.
 */
export function hoursFromNow(hours: number): BlockHeight {
  const futureTs = Math.floor(Date.now() / 1000) + hours * 3600;
  return timestampToBlockHeight(futureTs);
}
