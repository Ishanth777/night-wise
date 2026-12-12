import { createHash } from 'node:crypto';
import { getEnv } from '../config/env.js';
import { GooglePlacesSession } from '../integrations/google-places.js';
import { haversineM } from '../lib/geo.js';
import { nearby as nearbyLocal, type EmergencyDto } from '../repositories/emergency.repo.js';

export async function nearbyEmergency(lat: number, lng: number, radiusM: number, type?: string): Promise<EmergencyDto[]> {
  if (getEnv().placesConfigured) {
    const places = await new GooglePlacesSession(1).nearby(lat, lng, radiusM, ['police', 'hospital'], true);
    if (places !== null) return places
      .filter((place) => place.businessStatus !== 'CLOSED_PERMANENTLY')
      .map((place) => ({
        id: parseInt(createHash('sha256').update(place.id).digest('hex').slice(0, 10), 16),
        source: 'google' as const,
        type: place.primaryType === 'police' || place.types?.includes('police') ? 'police' : 'hospital',
        name: place.displayName?.text ?? null, contact: place.nationalPhoneNumber ?? null,
        verified: false,
        distanceM: Math.round(haversineM([lat, lng], [place.location.latitude, place.location.longitude])),
        lat: place.location.latitude, lng: place.location.longitude,
      })).filter((place) => !type || place.type === type).sort((a, b) => a.distanceM - b.distanceM);
  }
  return (await nearbyLocal(lat, lng, radiusM, type)).map((place) => ({ ...place, source: 'osm' }));
}
