import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  env: { placesConfigured: true, GOOGLE_PLACES_API_KEY: 'unit-test-key',
    PLACES_MAX_REQUESTS_PER_RECOMMENDATION: 12, PLACES_MONTHLY_REQUEST_LIMIT: 200,
    PLACES_MONTHLY_BUDGET_CAP_USD: 20, PLACES_ESTIMATED_COST_PER_REQUEST_USD: 0.1 },
  redis: { status: 'ready', eval: vi.fn() },
}));
vi.mock('../config/env.js', () => ({ getEnv: () => mocks.env }));
vi.mock('../lib/cache.js', () => ({ getRedis: () => mocks.redis }));
vi.mock('../lib/logger.js', () => ({ default: { warn: vi.fn() } }));
import { GooglePlacesSession, googleOpenAt, type GooglePlace } from './google-places.js';

const now = new Date('2026-12-12T20:00:00+05:30');
const place: GooglePlace = {
  id: 'p1', location: { latitude: 12.97, longitude: 77.59 }, businessStatus: 'OPERATIONAL',
  currentOpeningHours: { openNow: true, periods: [{
    open: { date: { year: 2026, month: 12, day: 12 }, hour: 18 },
    close: { date: { year: 2026, month: 12, day: 13 }, hour: 1 },
  }] },
};

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); mocks.redis.eval.mockReset(); mocks.redis.status = 'ready'; });

describe('Google Places opening hours', () => {
  it('evaluates overnight hours at departure, without reusing openNow for later departures', () => {
    expect(googleOpenAt(place, new Date('2026-12-13T00:30:00+05:30'), now)).toBe(true);
    expect(googleOpenAt(place, new Date('2026-12-13T02:00:00+05:30'), now)).toBe(false);
  });
  it('keeps missing hours and unsupported dates unknown, and excludes closed businesses', () => {
    expect(googleOpenAt({ ...place, currentOpeningHours: undefined }, now, now)).toBeNull();
    expect(googleOpenAt(place, new Date('2026-12-11T20:00:00+05:30'), now)).toBeNull();
    expect(googleOpenAt({ ...place, businessStatus: 'CLOSED_PERMANENTLY' }, now, now)).toBe(false);
  });
  it('recognizes the documented 24/7 period', () => {
    expect(googleOpenAt({ ...place, currentOpeningHours: { periods: [{ open: { day: 0, hour: 0, minute: 0 } }] } },
      new Date('2026-12-13T04:00:00+05:30'), now)).toBe(true);
  });
});

describe('Google Places requests and spending controls', () => {
  it('reserves before calling, uses headers, and deduplicates within one request', async () => {
    mocks.redis.eval.mockResolvedValue(1);
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ places: [place, { id: 'invalid' }] }) });
    vi.stubGlobal('fetch', fetchMock);
    const session = new GooglePlacesSession();
    expect(await session.nearby(12.97, 77.59, 175, ['pharmacy'])).toEqual([place]);
    await session.nearby(12.97, 77.59, 175, ['pharmacy']);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).not.toContain('unit-test-key');
    expect(options.headers['X-Goog-Api-Key']).toBe('unit-test-key');
    expect(options.headers['X-Goog-FieldMask']).toContain('places.currentOpeningHours');
    expect(mocks.redis.eval).toHaveBeenCalledTimes(1);
  });
  it('sends no paid call when the allowance is exhausted or Redis is unavailable', async () => {
    mocks.redis.eval.mockResolvedValue(0);
    const fetchMock = vi.fn(); vi.stubGlobal('fetch', fetchMock);
    expect(await new GooglePlacesSession().search('pharmacy')).toBeNull();
    mocks.redis.status = 'end';
    expect(await new GooglePlacesSession().search('hospital')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('enforces a per-request cap and stops after an HTTP failure', async () => {
    mocks.redis.eval.mockResolvedValue(1);
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 403 }); vi.stubGlobal('fetch', fetchMock);
    const failed = new GooglePlacesSession();
    await failed.search('one'); await failed.search('two');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(failed.warnings.has('google_places_unavailable')).toBe(true);
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ places: [] }) });
    const capped = new GooglePlacesSession(1);
    await capped.search('one'); await capped.search('two');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(capped.warnings.has('google_places_budget_limited')).toBe(true);
  });
});
