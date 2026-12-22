import { describe, expect, it } from 'vitest';
import { hoursLabel, pct, cap, ago } from '../utils/format';

describe('format helpers', () => {
  it('labels time until full without inventing values', () => {
    expect(hoursLabel(null)).toBe('Not within 12 h');
    expect(hoursLabel(0)).toBe('Already full');
    expect(hoursLabel(0.5)).toBe('30 min');
    expect(hoursLabel(3.5)).toBe('3.5 h');
  });
  it('formats percentages and missing values', () => {
    expect(pct(70.4)).toBe('70%');
    expect(pct(null)).toBe('—');
  });
  it('capitalises snake_case', () => expect(cap('in_progress')).toBe('In progress'));
  it('handles never-seen timestamps', () => expect(ago(null)).toBe('never'));
});
