import { describe, expect, it } from 'vitest';
import {
  SHA256,
  dateOnly,
  isCalendarDateString,
  isNonEmptyString,
  isOneOf,
  isRecord,
  isTimestampString,
  occursAfter,
} from './primitives';

describe('isOneOf', () => {
  const VALUES = ['detected', 'promoted', 'dismissed'] as const;

  it('accepts an exact member and rejects everything else', () => {
    expect(isOneOf(VALUES, 'detected')).toBe(true);
    expect(isOneOf(VALUES, 'unknown')).toBe(false);
    expect(isOneOf(VALUES, 'Detected')).toBe(false);
    expect(isOneOf(VALUES, ' detected')).toBe(false);
    expect(isOneOf(VALUES, 'detected ')).toBe(false);
    expect(isOneOf(VALUES, 'DETECTED')).toBe(false);
  });

  it('accepts only strings and never coerces other values', () => {
    expect(isOneOf(VALUES, 1)).toBe(false);
    expect(isOneOf(VALUES, null)).toBe(false);
    expect(isOneOf(VALUES, undefined)).toBe(false);
    expect(isOneOf(VALUES, true)).toBe(false);
    expect(isOneOf(VALUES, ['detected'])).toBe(false);
    expect(isOneOf(VALUES, { toString: () => 'detected' })).toBe(false);
  });

  it('rejects everything for an empty allow-list', () => {
    expect(isOneOf([], 'detected')).toBe(false);
  });
});

describe('isNonEmptyString', () => {
  it('accepts any string with at least one non-whitespace character', () => {
    expect(isNonEmptyString('a')).toBe(true);
    expect(isNonEmptyString('  a  ')).toBe(true);
    expect(isNonEmptyString('\ta')).toBe(true);
  });

  it('rejects empty, whitespace-only and non-string values', () => {
    expect(isNonEmptyString('')).toBe(false);
    expect(isNonEmptyString(' ')).toBe(false);
    expect(isNonEmptyString('\t\n ')).toBe(false);
    expect(isNonEmptyString(0)).toBe(false);
    expect(isNonEmptyString(null)).toBe(false);
    expect(isNonEmptyString(undefined)).toBe(false);
    expect(isNonEmptyString(['a'])).toBe(false);
  });
});

describe('isRecord', () => {
  it('accepts plain objects including empty and null-valued ones', () => {
    expect(isRecord({})).toBe(true);
    expect(isRecord({ a: 1 })).toBe(true);
    expect(isRecord({ a: null })).toBe(true);
    expect(isRecord(Object.create(null))).toBe(true);
  });

  it('rejects arrays, null, undefined and primitives', () => {
    expect(isRecord([])).toBe(false);
    expect(isRecord([1, 2])).toBe(false);
    expect(isRecord(null)).toBe(false);
    expect(isRecord(undefined)).toBe(false);
    expect(isRecord('text')).toBe(false);
    expect(isRecord(42)).toBe(false);
    expect(isRecord(true)).toBe(false);
  });
});

describe('isCalendarDateString', () => {
  it('accepts well-formed real calendar dates', () => {
    expect(isCalendarDateString('2026-12-05')).toBe(true);
    expect(isCalendarDateString('2024-02-29')).toBe(true);
    expect(isCalendarDateString('2000-02-29')).toBe(true);
    expect(isCalendarDateString('0001-01-01')).toBe(true);
  });

  it('rejects malformed shapes', () => {
    expect(isCalendarDateString('2026-12-5')).toBe(false);
    expect(isCalendarDateString('26-12-05')).toBe(false);
    expect(isCalendarDateString('2026-13-01')).toBe(false);
    expect(isCalendarDateString('2026-00-10')).toBe(false);
    expect(isCalendarDateString('20261205')).toBe(false);
    expect(isCalendarDateString('2026-12-05T00:00:00Z')).toBe(false);
    expect(isCalendarDateString(' 2026-12-05')).toBe(false);
    expect(isCalendarDateString('2026-12-05 ')).toBe(false);
    expect(isCalendarDateString('')).toBe(false);
  });

  it('rejects calendar-impossible dates without rollover', () => {
    expect(isCalendarDateString('2023-02-29')).toBe(false);
    expect(isCalendarDateString('1900-02-29')).toBe(false);
    expect(isCalendarDateString('2026-04-31')).toBe(false);
    expect(isCalendarDateString('2026-12-32')).toBe(false);
    expect(isCalendarDateString('2026-00-01')).toBe(false);
  });

  it('rejects non-strings', () => {
    expect(isCalendarDateString(20261205)).toBe(false);
    expect(isCalendarDateString(null)).toBe(false);
    expect(isCalendarDateString(undefined)).toBe(false);
    expect(isCalendarDateString(new Date('2026-12-05'))).toBe(false);
  });
});

describe('isTimestampString', () => {
  it('accepts RFC 3339 timestamps with Z and numeric offsets', () => {
    expect(isTimestampString('2026-12-05T00:00:00Z')).toBe(true);
    expect(isTimestampString('2026-12-05T13:45:30.123Z')).toBe(true);
    expect(isTimestampString('2026-12-05T13:45:30+11:00')).toBe(true);
    expect(isTimestampString('2026-12-05T13:45:30-05:00')).toBe(true);
    expect(isTimestampString('2024-02-29T23:59:59.999999Z')).toBe(true);
    expect(isTimestampString('2026-12-05T00:00:00.000000000Z')).toBe(true);
  });

  it('rejects malformed shapes', () => {
    expect(isTimestampString('2026-12-05')).toBe(false);
    expect(isTimestampString('2026-12-05 00:00:00Z')).toBe(false);
    expect(isTimestampString('2026-12-05T24:00:00Z')).toBe(false);
    expect(isTimestampString('2026-12-05T23:60:00Z')).toBe(false);
    expect(isTimestampString('2026-12-05T00:00Z')).toBe(false);
    expect(isTimestampString('2026-12-05T00:00:00')).toBe(false);
    expect(isTimestampString('2026-12-05T00:00:00+1100')).toBe(false);
    expect(isTimestampString('2026-12-05T00:00:00Z ')).toBe(false);
    expect(isTimestampString('')).toBe(false);
  });

  it('rejects timestamps whose date part is calendar-impossible', () => {
    expect(isTimestampString('2023-02-29T00:00:00Z')).toBe(false);
    expect(isTimestampString('2026-04-31T00:00:00Z')).toBe(false);
    expect(isTimestampString('2026-13-01T00:00:00Z')).toBe(false);
  });

  it('rejects non-strings', () => {
    expect(isTimestampString(new Date('2026-12-05T00:00:00Z'))).toBe(false);
    expect(isTimestampString(20261205)).toBe(false);
    expect(isTimestampString(null)).toBe(false);
    expect(isTimestampString(undefined)).toBe(false);
  });
});

describe('occursAfter', () => {
  it('is true when the earlier argument is strictly later in time', () => {
    expect(occursAfter('2026-12-05T12:00:00Z', '2026-12-05T11:59:59Z')).toBe(
      true,
    );
  });

  it('is false for equal timestamps regardless of offset representation', () => {
    expect(occursAfter('2026-12-05T12:00:00Z', '2026-12-05T12:00:00Z')).toBe(
      false,
    );
    expect(occursAfter('2026-12-05T12:00:00Z', '2026-12-05T23:00:00+11:00')).toBe(
      false,
    );
    expect(
      occursAfter('2026-12-05T22:00:00-05:00', '2026-12-06T03:00:00Z'),
    ).toBe(false);
  });

  it('compares across offsets by absolute time', () => {
    expect(occursAfter('2026-12-05T00:00:00+11:00', '2026-12-04T12:00:00Z')).toBe(
      true,
    );
    expect(occursAfter('2026-12-05T00:00:00Z', '2026-12-04T23:59:59-05:00')).toBe(
      false,
    );
  });

  it('is false for equal instants expressed with different fractional precision', () => {
    expect(occursAfter('2026-12-05T12:00:00.000Z', '2026-12-05T12:00:00Z')).toBe(
      false,
    );
    expect(occursAfter('2026-12-05T12:00:00.001Z', '2026-12-05T12:00:00Z')).toBe(
      true,
    );
  });

  it('is false unless both arguments are valid timestamps', () => {
    expect(occursAfter('2026-12-05T12:00:00Z', '2023-02-29T00:00:00Z')).toBe(
      false,
    );
    expect(occursAfter('2023-02-29T00:00:00Z', '2026-12-05T12:00:00Z')).toBe(
      false,
    );
    expect(occursAfter('not-a-date', '2026-12-05T12:00:00Z')).toBe(false);
    expect(occursAfter('2026-12-05T12:00:00Z', null)).toBe(false);
    expect(occursAfter(undefined, undefined)).toBe(false);
    expect(occursAfter(new Date('2026-12-05T12:00:00Z'), 'x')).toBe(false);
  });
});

describe('dateOnly', () => {
  it('keeps the UTC calendar day of a Date', () => {
    expect(dateOnly(new Date('2026-12-05T23:30:00Z'))).toBe('2026-12-05');
    expect(dateOnly(new Date('2024-02-29T00:00:00Z'))).toBe('2024-02-29');
  });

  it('keeps the leading ten characters of a string', () => {
    expect(dateOnly('2026-12-05')).toBe('2026-12-05');
    expect(dateOnly('2026-12-05T13:45:30.123Z')).toBe('2026-12-05');
    expect(dateOnly('2026-12-05T00:00:00+11:00')).toBe('2026-12-05');
  });

  it('does not validate the result', () => {
    expect(dateOnly('2023-02-29T00:00:00Z')).toBe('2023-02-29');
    expect(dateOnly('garbage')).toBe('garbage');
  });
});

describe('SHA256', () => {
  it('matches exactly 64 lowercase hex characters', () => {
    expect(SHA256.test('a'.repeat(64))).toBe(true);
    expect(SHA256.test('0123456789abcdef'.repeat(4))).toBe(true);
  });

  it('rejects anything else', () => {
    expect(SHA256.test('a'.repeat(63))).toBe(false);
    expect(SHA256.test('a'.repeat(65))).toBe(false);
    expect(SHA256.test('A'.repeat(64))).toBe(false);
    expect(SHA256.test('g'.repeat(64))).toBe(false);
    expect(SHA256.test(' ' + 'a'.repeat(63))).toBe(false);
    expect(SHA256.test(''.padEnd(64, ' '))).toBe(false);
  });
});