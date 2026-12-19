import { haversineM } from '../lib/geo.js';

/** Sensitivity band for missing evidence. This is a heuristic, not a statistical confidence interval. */
export function sensitivityBand(score: number, confidence: number, available: boolean) {
  if (!available) return { low: 0, high: 100, method: 'missing-evidence sensitivity' };
  const margin = Math.ceil(30 * (1 - Math.max(0, Math.min(1, confidence))));
  return { low: Math.max(0, score - margin), high: Math.min(100, score + margin),
    method: 'missing-evidence sensitivity' };
}

type Point = [number, number]; // longitude, latitude
function distance(a: Point, b: Point) { return haversineM([a[1], a[0]], [b[1], b[0]]); }
function segmentDistance(p: Point, a: Point, b: Point): number {
  const scale = Math.cos(p[1] * Math.PI / 180);
  const x = (b[0] - a[0]) * scale, y = b[1] - a[1];
  const px = (p[0] - a[0]) * scale, py = p[1] - a[1];
  const t = Math.max(0, Math.min(1, (px*x + py*y) / (x*x + y*y || 1)));
  return distance(p, [a[0] + t*(b[0]-a[0]), a[1] + t*(b[1]-a[1])]);
}

/** Sample by distance so sparse and dense polylines receive comparable treatment. */
function samples(line: number[][], step = 50): Point[] {
  const out: Point[] = [];
  let next = step / 2, travelled = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i-1] as Point, b = line[i] as Point, len = distance(a,b);
    while (next <= travelled + len && out.length < 3000) {
      const t = (next - travelled) / (len || 1);
      out.push([a[0] + t*(b[0]-a[0]), a[1] + t*(b[1]-a[1])]);
      next += step;
    }
    travelled += len;
  }
  return out.length ? out : line.length ? [line[0] as Point] : [];
}
function fractionNear(a: number[][], b: number[][]): number {
  const points = samples(a);
  if (!points.length || b.length < 2) return 0;
  return points.filter(p => {
    for (let i = 1; i < b.length; i++) {
      const u=b[i-1] as Point, v=b[i] as Point, pad=0.00025;
      if (p[0] < Math.min(u[0],v[0])-pad || p[0] > Math.max(u[0],v[0])+pad ||
          p[1] < Math.min(u[1],v[1])-pad || p[1] > Math.max(u[1],v[1])+pad) continue;
      if (segmentDistance(p,u,v) <= 20) return true;
    }
    return false;
  }).length / points.length;
}
export function routeOverlap(a: number[][], b: number[][]): number {
  return Math.min(fractionNear(a,b), fractionNear(b,a));
}
export function distinguishable(best: ReturnType<typeof sensitivityBand>, other: ReturnType<typeof sensitivityBand>) {
  return best.low > other.high;
}
