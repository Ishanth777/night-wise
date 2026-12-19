import { describe, expect, it } from 'vitest';
import { sensitivityBand, distinguishable, routeOverlap } from './route-evidence.js';

describe('evidence sensitivity and diversity', () => {
  it('widens with missing evidence and never exceeds score bounds', () => {
    expect(sensitivityBand(80,1,true)).toMatchObject({low:80,high:80});
    expect(sensitivityBand(80,0,true)).toMatchObject({low:50,high:100});
    expect(sensitivityBand(80,0,false)).toMatchObject({low:0,high:100});
    expect(distinguishable(sensitivityBand(80,.5,true),sensitivityBand(70,.5,true))).toBe(false);
    expect(distinguishable(sensitivityBand(90,1,true),sensitivityBand(50,1,true))).toBe(true);
  });
  it('detects overlap along segments with different vertex densities', () => {
    const a=[[77.6,12.97],[77.61,12.97]];
    const b=[[77.6,12.97],[77.605,12.97],[77.61,12.97]];
    const c=[[77.6,12.97],[77.605,12.975],[77.61,12.97]];
    expect(routeOverlap(a,b)).toBeGreaterThan(.99);
    expect(routeOverlap(a,c)).toBeLessThan(.2);
  });
});
