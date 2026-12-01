import { CITIES } from './cities';
import { CITY_REGIONS, CITY_SCOPES, SCOPE_NAMES, SCOPE_REGIONS, type LatLngBounds } from './logic/mapBounds';
import type { CityName } from './types';

export type MapCity = {
  name: string;
  center: [number, number];
  zoom: number;
  bounds: LatLngBounds;
  minZoom: number;
  maxZoom: number;
  pinBounds: LatLngBounds;
};

export function presetCity(name: CityName): MapCity {
  const { c, z, bboxBounds: [south, north, west, east] } = CITIES[name];
  return { ...CITY_REGIONS[name], center: c, zoom: z, pinBounds: [[south, west], [north, east]] };
}

/** The client viewport and server tile guard must agree on the overview area. */
export function mapArea(cities: readonly MapCity[]) {
  const first = cities[0];
  if (!first) throw new Error('A map requires at least one city');
  if (cities.length === 1) return { ...first, overviewOnly: false };
  const scope = SCOPE_NAMES.find((key) => CITY_SCOPES[key].length === cities.length &&
    CITY_SCOPES[key].every((name) => cities.some((city) => city.name === name)));
  if (scope) return { ...SCOPE_REGIONS[scope], overviewOnly: true };
  const bounds: LatLngBounds = [
    [Math.min(...cities.map(c => c.bounds[0][0])), Math.min(...cities.map(c => c.bounds[0][1]))],
    [Math.max(...cities.map(c => c.bounds[1][0])), Math.max(...cities.map(c => c.bounds[1][1]))],
  ];
  return { bounds, minZoom: 1, maxZoom: Math.max(...cities.map(c => c.maxZoom)), overviewOnly: false };
}
