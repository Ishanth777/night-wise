/**
 * Day/night switch for the lighting indicator.
 *
 * A fixed 06:00-18:00 window is wrong for Bengaluru: in December the sun sets ~17:58 and rises
 * ~06:35, in June it sets ~18:45. We compute the sun's elevation (NOAA low-precision formulas,
 * good to ~0.1 deg) and call it "dark" once the sun is more than `thresholdDeg` below the horizon
 * (-3 deg ~= 12-15 min after sunset / before sunrise, i.e. when street lights are actually on).
 */
const RAD = Math.PI / 180;
const BLR = { lat: 12.9716, lng: 77.5946 };

export function sunElevationDeg(at: Date, lat = BLR.lat, lng = BLR.lng): number {
  const jd = at.getTime() / 86400000 + 2440587.5;
  const n = jd - 2451545.0;
  const mod = (x: number, m: number) => ((x % m) + m) % m;
  const L = mod(280.46 + 0.9856474 * n, 360);
  const g = mod(357.528 + 0.9856003 * n, 360) * RAD;
  const lambda = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
  const eps = (23.439 - 0.0000004 * n) * RAD;
  const decl = Math.asin(Math.sin(eps) * Math.sin(lambda));
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda));
  const gmstHours = mod(18.697374558 + 24.06570982441908 * n, 24);
  const lst = mod(gmstHours + lng / 15, 24) * 15 * RAD;
  const ha = lst - ra;
  const latR = lat * RAD;
  return Math.asin(Math.sin(latR) * Math.sin(decl) + Math.cos(latR) * Math.cos(decl) * Math.cos(ha)) / RAD;
}

export function isDarkHours(at: Date, opts: { lat?: number; lng?: number; thresholdDeg?: number } = {}): boolean {
  return sunElevationDeg(at, opts.lat, opts.lng) < (opts.thresholdDeg ?? -3);
}
