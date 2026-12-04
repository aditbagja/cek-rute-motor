import type { LatLngPoint } from '@/types/commute';

/**
 * Generates an official Google Maps URL for two-wheeler turn-by-turn navigation.
 * Uses free unlimited Google Maps URLs (no quota consumed).
 */
export function buildGoogleMapsNavigationUrl(params: {
  origin: LatLngPoint;
  destination: LatLngPoint;
  waypoints?: LatLngPoint[];
}): string {
  const url = new URL('https://www.google.com/maps/dir/');
  url.searchParams.set('api', '1');
  url.searchParams.set('origin', `${params.origin.lat.toFixed(6)},${params.origin.lng.toFixed(6)}`);
  url.searchParams.set('destination', `${params.destination.lat.toFixed(6)},${params.destination.lng.toFixed(6)}`);
  url.searchParams.set('travelmode', 'two-wheeler');
  url.searchParams.set('dir_action', 'navigate');

  if (params.waypoints && params.waypoints.length > 0) {
    const wpString = params.waypoints
      .slice(0, 5)
      .map((w) => `${w.lat.toFixed(6)},${w.lng.toFixed(6)}`)
      .join('|');
    url.searchParams.set('waypoints', wpString);
  }

  return url.toString();
}
