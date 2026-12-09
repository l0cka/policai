import { describe, expect, it } from 'vitest';
import { isValidCalendarDate, sydneyCalendarDate } from './calendar-date';

describe('isValidCalendarDate', () => {
  it('accepts real calendar days, including leap days in leap years', () => {
    expect(isValidCalendarDate('2024-01-01')).toBe(true);
    expect(isValidCalendarDate('2024-06-15')).toBe(true);
    expect(isValidCalendarDate('2024-12-31')).toBe(true);
    expect(isValidCalendarDate('2024-02-29')).toBe(true);
    expect(isValidCalendarDate('2000-02-29')).toBe(true);
  });

  it('rejects February 29 outside a leap year, including century non-leap years', () => {
    expect(isValidCalendarDate('2023-02-29')).toBe(false);
    expect(isValidCalendarDate('1900-02-29')).toBe(false);
    expect(isValidCalendarDate('2100-02-29')).toBe(false);
  });

  it('rejects days that do not exist in the stated month', () => {
    expect(isValidCalendarDate('2024-04-31')).toBe(false);
    expect(isValidCalendarDate('2024-02-30')).toBe(false);
    expect(isValidCalendarDate('2024-01-00')).toBe(false);
  });

  it('rejects out-of-range months', () => {
    expect(isValidCalendarDate('2024-00-10')).toBe(false);
    expect(isValidCalendarDate('2024-13-01')).toBe(false);
  });

  it('reads four-digit years as-is instead of applying a 1900 offset', () => {
    expect(isValidCalendarDate('0099-12-31')).toBe(true);
  });

  it('rejects malformed input instead of rolling it over', () => {
    expect(isValidCalendarDate('')).toBe(false);
    expect(isValidCalendarDate('2024-2-9')).toBe(false);
    expect(isValidCalendarDate('24-02-29')).toBe(false);
    expect(isValidCalendarDate('20240229')).toBe(false);
    expect(isValidCalendarDate('2024-02')).toBe(false);
    expect(isValidCalendarDate('2024-02-29T00:00:00Z')).toBe(false);
    expect(isValidCalendarDate(' 2024-02-29')).toBe(false);
    expect(isValidCalendarDate('2024-02-29 ')).toBe(false);
    expect(isValidCalendarDate('2024-02-29\n')).toBe(false);
  });
});

describe('sydneyCalendarDate', () => {
  it('returns the Sydney calendar day rather than the UTC day', () => {
    expect(sydneyCalendarDate(new Date('2024-06-01T14:30:00Z'))).toBe('2024-06-02');
  });

  it('keeps the same Sydney day for early UTC hours', () => {
    expect(sydneyCalendarDate(new Date('2024-06-01T00:30:00Z'))).toBe('2024-06-01');
  });

  it('rolls the year forward at the end of the UTC year', () => {
    expect(sydneyCalendarDate(new Date('2023-12-31T14:00:00Z'))).toBe('2024-01-01');
  });

  it('applies AEDT (+11) during southern-hemisphere daylight time', () => {
    expect(sydneyCalendarDate(new Date('2024-01-01T13:30:00Z'))).toBe('2024-01-02');
  });

  it('applies AEST (+10) before daylight time starts in October', () => {
    expect(sydneyCalendarDate(new Date('2024-10-05T13:30:00Z'))).toBe('2024-10-05');
  });

  it('applies AEDT (+11) after daylight time starts in October', () => {
    expect(sydneyCalendarDate(new Date('2024-10-06T13:30:00Z'))).toBe('2024-10-07');
  });

  it('applies AEDT (+11) shortly before daylight time ends in April', () => {
    expect(sydneyCalendarDate(new Date('2024-04-06T13:30:00Z'))).toBe('2024-04-07');
  });
});