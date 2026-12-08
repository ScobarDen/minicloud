// Unit tests for the plan formatting helpers (plain vitest, no Nuxt runtime).
import { describe, expect, it } from 'vitest';
import { formatPlanSpecs, formatPrice } from './format';

describe('format', () => {
  it('formats a monthly price', () => {
    expect(formatPrice(5)).toBe('$5 / mo');
  });

  it('formats plan specs in one line', () => {
    expect(formatPlanSpecs({ cpu: 4, ramGb: 8, diskGb: 160 })).toBe(
      '4 vCPU · 8 GB RAM · 160 GB SSD',
    );
  });
});
