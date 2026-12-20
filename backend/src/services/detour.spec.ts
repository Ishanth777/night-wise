import { describe, expect, it } from 'vitest';
import { withinDetourBudget, alternateWaypoints } from './ranking.service.js';

describe('detour budget', () => {
  it('enforces both the absolute and proportional limits', () => {
    expect(withinDetourBudget(1200, 1000, 8, 1.4)).toBe(true);
    expect(withinDetourBudget(1500, 1000, 8, 1.4)).toBe(false);
    expect(withinDetourBudget(4000, 3500, 5, 1.25)).toBe(false);
    expect(withinDetourBudget(1000, 1000, 5, 1.25)).toBe(true);
  });
});

describe('alternate waypoints', () => {
  it('searches both sides of the journey without changing endpoints', () => {
    const points = alternateWaypoints({lat:12.97,lng:77.60},{lat:13.01,lng:77.60});
    expect(points).toHaveLength(4);
    expect(points[0].lng).toBeLessThan(77.60);
    expect(points[1].lng).toBeGreaterThan(77.60);
    expect(alternateWaypoints({lat:12.97,lng:77.60},{lat:12.97,lng:77.60})).toEqual([]);
  });
});
