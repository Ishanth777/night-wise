import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchTrafficDurations, parseGoogleDurationS, sampleIntermediates } from './google-routes.js';
import type { ValhallaRouteCandidate } from './valhalla.js';

describe('google-routes helpers', () => {
  it('parses Google duration strings into rounded seconds', () => {
    expect(parseGoogleDurationS('1842s')).toBe(1842);
    expect(parseGoogleDurationS('95.6s')).toBe(96);
    expect(parseGoogleDurationS('0s')).toBeNull();
    expect(parseGoogleDurationS(undefined)).toBeNull();
  });

  it('samples up to 3 interior waypoints for longer geometries', () => {
    const short = [[77.5, 12.9], [77.6, 13.0]];
    expect(sampleIntermediates(short)).toEqual([]);

    const long = Array.from({ length: 10 }, (_, i) => [77.5 + i * 0.01, 12.9 + i * 0.01]);
    const vias = sampleIntermediates(long);
    expect(vias).toHaveLength(3);
    expect(vias[0]).toEqual(long[2]);
    expect(vias[1]).toEqual(long[5]);
    expect(vias[2]).toEqual(long[7]);
  });
});

describe('fetchTrafficDurations', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('queries Google Routes API with TWO_WHEELER and TRAFFIC_AWARE when key is set', async () => {
    vi.stubEnv('DATABASE_URL', 'postgres://localhost/test');
    vi.stubEnv('JWT_SECRET', '0123456789abcdef0123456789abcdef');
    vi.stubEnv('JWT_REFRESH_SECRET', 'abcdef0123456789abcdef0123456789');
    vi.stubEnv('GOOGLE_MAPS_API_KEY', 'test-maps-key');

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ routes: [{ duration: '1450s' }] }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const { fetchTrafficDurations: run } = await import('./google-routes.js');
    const candidate: ValhallaRouteCandidate = {
      geometry: [
        [77.59, 12.97],
        [77.60, 12.98],
        [77.61, 12.98],
        [77.62, 12.99],
        [77.63, 12.99],
        [77.64, 13.00],
      ],
      lengthKm: 7.2,
      durationS: 720,
    };

    const durations = await run([candidate], {
      mode: 'vehicle',
      vehicleType: 'two_wheeler',
      departureTime: new Date(Date.now() + 120_000),
    });

    expect(durations).toEqual([1450]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0];
    const parsedBody = JSON.parse(init.body as string);
    expect(parsedBody.travelMode).toBe('TWO_WHEELER');
    expect(parsedBody.routingPreference).toBe('TRAFFIC_AWARE');
    expect(parsedBody.intermediates).toHaveLength(3);
    expect(init.headers['X-Goog-Api-Key']).toBe('test-maps-key');
  });

  it('returns nulls without calling fetch for walk mode', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const candidate: ValhallaRouteCandidate = {
      geometry: [[77.59, 12.97], [77.60, 12.98]],
      lengthKm: 1.2,
      durationS: 900,
    };
    const durations = await fetchTrafficDurations([candidate], {
      mode: 'walk',
      vehicleType: null,
      departureTime: new Date(),
    });
    expect(durations).toEqual([null]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
