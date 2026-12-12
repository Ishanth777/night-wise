import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

it.each([['false', false], ['true', true]])('parses PLACES_ENABLED=%s explicitly', async (flag, enabled) => {
  vi.stubEnv('DATABASE_URL', 'postgres://unit-test');
  vi.stubEnv('JWT_SECRET', 'unit-test-secret-long-enough');
  vi.stubEnv('JWT_REFRESH_SECRET', 'unit-test-refresh-long-enough');
  vi.stubEnv('GOOGLE_PLACES_API_KEY', 'unit-test-key');
  vi.stubEnv('MAP_PROVIDER', 'google');
  vi.stubEnv('PLACES_ENABLED', flag);
  const { getEnv } = await import('./env.js');
  expect(getEnv().PLACES_ENABLED).toBe(enabled);
  expect(getEnv().placesConfigured).toBe(enabled);
});

it('blocks Google Places for the OSM map even with a configured key and enabled flag', async () => {
  vi.stubEnv('DATABASE_URL', 'postgres://unit-test');
  vi.stubEnv('JWT_SECRET', 'unit-test-secret-long-enough');
  vi.stubEnv('JWT_REFRESH_SECRET', 'unit-test-refresh-long-enough');
  vi.stubEnv('GOOGLE_PLACES_API_KEY', 'unit-test-key');
  vi.stubEnv('PLACES_ENABLED', 'true');
  vi.stubEnv('MAP_PROVIDER', 'osm');
  const { getEnv } = await import('./env.js');
  expect(getEnv().placesConfigured).toBe(false);
});
