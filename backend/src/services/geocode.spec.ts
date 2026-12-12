import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  cacheGet: vi.fn(), cacheSet: vi.fn(),
  redis: { status: 'ready', set: vi.fn() },
}));
vi.mock('../config/env.js', () => ({ getEnv: () => ({ placesConfigured: false }) }));
vi.mock('../lib/cache.js', () => ({
  cacheGet: mocks.cacheGet, cacheSet: mocks.cacheSet, getRedis: () => mocks.redis,
}));
import { searchPlaces } from './geocode.service.js';

beforeEach(() => {
  vi.stubEnv('PHOTON_URL', '');
  vi.stubEnv('NOMINATIM_URL', 'https://nominatim.openstreetmap.org');
  mocks.cacheGet.mockResolvedValue(null);
  mocks.redis.set.mockResolvedValue('OK');
});
afterEach(() => { vi.resetAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it('allows one public geocoding request and blocks another when the shared slot is occupied', async () => {
  mocks.redis.set.mockResolvedValueOnce('OK').mockResolvedValueOnce(null);
  const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => [
    { osm_type: 'node', osm_id: 123, display_name: 'MG Road', lat: '12.9756', lon: '77.6040' },
  ] });
  vi.stubGlobal('fetch', fetchMock);
  expect((await searchPlaces('MG Road'))[0].id).toBe('osm_node_123');
  await expect(searchPlaces('Cubbon Park')).rejects.toThrow('Public place search is busy');
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(mocks.redis.set).toHaveBeenCalledWith('geocoder:nominatim:public:slot', '1', 'PX', 1100, 'NX');
});

it('returns cached OSM results without consuming a public request slot', async () => {
  const results = [{ id: 'osm_node_123', name: 'MG Road', lat: 12.9756, lng: 77.6040, type: 'road' }];
  mocks.cacheGet.mockResolvedValue(JSON.stringify(results));
  const fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  expect(await searchPlaces('MG Road')).toEqual(results);
  expect(mocks.redis.set).not.toHaveBeenCalled();
  expect(fetchMock).not.toHaveBeenCalled();
});
