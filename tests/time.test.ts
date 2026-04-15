/**
 * Tests for time utilities.
 */

import { describe, it, expect } from 'vitest';
import {
  timestampToBlockHeight,
  blockHeightToTimestamp,
  timestampToHours,
  hoursToTimestamp,
  splitUint32,
  joinUint32,
  planIncrements,
} from '../src/time-utils.js';

describe('Block height ↔ timestamp conversion', () => {
  it('round-trips correctly', () => {
    const ts = 1744000000;
    const height = timestampToBlockHeight(ts);
    const back = blockHeightToTimestamp(height);
    // Within 6 seconds (one block) of original
    expect(Math.abs(back - ts)).toBeLessThan(6);
  });

  it('timestampToBlockHeight uses ~6s per block', () => {
    expect(timestampToBlockHeight(60)).toBe(10); // 60s / 6 = 10 blocks
    expect(timestampToBlockHeight(3600)).toBe(600); // 1 hour = 600 blocks
  });
});

describe('Hours-since-epoch', () => {
  it('converts known timestamp', () => {
    // 2025-01-01 00:00:00 UTC = 1735689600
    const hours = timestampToHours(1735689600);
    expect(hours).toBe(482136);
  });

  it('round-trips', () => {
    const ts = 1744000000;
    const hours = timestampToHours(ts);
    expect(hoursToTimestamp(hours)).toBe(ts - (ts % 3600));
  });
});

describe('Uint32 split/join', () => {
  it('splits zero', () => {
    expect(splitUint32(0)).toEqual({ hi: 0, lo: 0 });
  });

  it('splits max Uint16', () => {
    expect(splitUint32(0xFFFF)).toEqual({ hi: 0, lo: 0xFFFF });
  });

  it('splits value > Uint16', () => {
    const result = splitUint32(0x12345678);
    expect(result.hi).toBe(0x1234);
    expect(result.lo).toBe(0x5678);
  });

  it('splits max Uint32', () => {
    expect(splitUint32(0xFFFFFFFF)).toEqual({ hi: 0xFFFF, lo: 0xFFFF });
  });

  it('round-trips', () => {
    for (const val of [0, 1, 0xFFFF, 0x10000, 0x12345678, 0xFFFFFFFF]) {
      const { hi, lo } = splitUint32(val);
      expect(joinUint32(hi, lo)).toBe(val >>> 0); // unsigned
    }
  });

  it('rejects out-of-range', () => {
    expect(() => splitUint32(-1)).toThrow();
    expect(() => splitUint32(0x100000000)).toThrow();
  });
});

describe('Counter increment planning', () => {
  it('small value needs 1 counter', () => {
    const plan = planIncrements(100);
    expect(plan).toEqual([{ counterIndex: 0, increments: 100 }]);
  });

  it('exactly 65536 needs 2 counters', () => {
    const plan = planIncrements(65536);
    expect(plan.length).toBe(2);
    expect(plan[0].increments).toBe(0);
    expect(plan[1].increments).toBe(1);
  });

  it('large value (Unix timestamp) needs multiple counters', () => {
    const plan = planIncrements(1744000000);
    // 1744000000 / 65536 ≈ 26611.7 → need at least 3 counters
    expect(plan.length).toBeGreaterThanOrEqual(3);
    // Verify reconstruction
    const reconstructed = plan.reduce((sum, p) => sum + p.increments * (65536 ** p.counterIndex), 0);
    expect(reconstructed).toBe(1744000000);
  });

  it('handles 0', () => {
    const plan = planIncrements(0);
    expect(plan).toEqual([]);
  });
});
