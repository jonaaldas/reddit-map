import type { MapCity } from '../../shared/mapCity';
import type { LatLngBounds } from '../../shared';

type PhotonFeature = {
  properties?: { name?: string; state?: string; country?: string; countrycode?: string; extent?: number[] };
  geometry?: { coordinates?: number[] };
};

/** Only called with a city entered in the installation settings. */
export async function geocodeCity(query: string): Promise<MapCity | null> {
  const url = new URL('https://photon.komoot.io/api/');
  url.search = new URLSearchParams({ q: query, layer: 'city', limit: '1', lang: 'en' }).toString();
  const response = await fetch(url.toString(), { headers: { 'User-Agent': 'MapsOfPlaces/0.1 (Maps of Places; +https://github.com/jonaaldas)' } });
  if (!response.ok) throw new Error(`Photon returned HTTP ${response.status}`);
  const data: { features: PhotonFeature[] } = await response.json();
  const match = data.features[0];
  if (!match) return null;
  const [lon, lat] = match.geometry?.coordinates ?? [];
  const props = match.properties;
  if (!props?.name || !props.countrycode || lat === undefined || lon === undefined ||
      !Number.isFinite(lat) || Math.abs(lat) > 85 || !Number.isFinite(lon) || Math.abs(lon) > 180) {
    throw new Error('Invalid city coordinates from Photon');
  }
  const [west, north, east, south] = props.extent ?? [];
  let bounds: LatLngBounds;
  if (west !== undefined && north !== undefined && east !== undefined && south !== undefined &&
      west >= -180 && west <= lon && lon <= east && east <= 180 && west < east &&
      south >= -85 && south <= lat && lat <= north && north <= 85 && south < north) {
    bounds = [[south, west], [north, east]];
  } else {
    // Place nodes without an administrative boundary get a roughly 30 km wide map.
    const dy = 15 / 111;
    const dx = dy / Math.cos(lat * Math.PI / 180);
    bounds = [[Math.max(-85, lat - dy), Math.max(-180, lon - dx)],
      [Math.min(85, lat + dy), Math.min(180, lon + dx)]];
  }
  const name = [...new Set([props.name, props.state, props.country || props.countrycode].filter(Boolean))].join(', ');
  return { name, center: [lat, lon], zoom: 12, minZoom: 10, maxZoom: 13, bounds, pinBounds: bounds };
}
