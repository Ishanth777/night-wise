import { describe, expect, it } from 'vitest';
import { withinDetourBudget } from './ranking.service.js';

describe('detour budget', () => {
  it('enforces both the absolute and proportional limits', () => {
    expect(withinDetourBudget(1200, 1000, 8, 1.4)).toBe(true);
    expect(withinDetourBudget(1500, 1000, 8, 1.4)).toBe(false);
    expect(withinDetourBudget(4000, 3500, 5, 1.25)).toBe(false);
    expect(withinDetourBudget(1000, 1000, 5, 1.25)).toBe(true);
  });
});
