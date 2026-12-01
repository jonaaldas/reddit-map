import { context, redis, settings } from '@devvit/web/server';
import { expandToCities, inferCityFromSubreddit, inferScopeFromSubreddit } from '../../shared';
import { presetCity, type MapCity } from '../../shared/mapCity';
import { geocodeCity } from './geocodeCity';

type Selection = { cities: MapCity[]; error?: string };
const lookupUnavailable = 'City search is temporarily unavailable. Try again shortly.';

export async function resolveSelection(value: string, cachedOnly = false): Promise<Selection> {
  const cities: MapCity[] = [];
  // Keep existing comma-separated presets. New lists use semicolons so the
  // comma in "Ambato, Ecuador" stays part of the geographic query.
  for (const entry of value.split(/[;\n]|\s+\+\s+/).map(part => part.trim()).filter(Boolean)) {
    const presets = expandToCities(entry);
    if (presets) {
      cities.push(...presets.map(presetCity));
      continue;
    }
    if (entry.length > 200) return { cities: [], error: 'Use a shorter city name or separate cities with semicolons.' };
    const key = 'geocode:photon:v1:' + entry.toLowerCase().replace(/\s+/g, ' ');
    let city: MapCity | null;
    try {
      const cached = await redis.get(key);
      if (cached !== undefined && cached !== null) {
        city = JSON.parse(cached);
      } else {
        if (cachedOnly) return { cities: [], error: lookupUnavailable };
        city = await geocodeCity(entry);
        await redis.set(key, JSON.stringify(city), city ? {} : { expiration: new Date(Date.now() + 300_000) });
      }
    } catch (error) {
      console.warn('City lookup failed', error);
      return { cities: [], error: lookupUnavailable };
    }
    if (!city) return { cities: [], error: `Couldn’t find “${entry}”. Try the city name followed by its state or country.` };
    cities.push(city);
  }
  return { cities: [...new Map(cities.map(city => [city.center.join(','), city])).values()] };
}

export async function resolveCity(cachedOnly = false) {
  const rawSetting = await settings.get('cityName');
  const value = (Array.isArray(rawSetting) ? rawSetting.join(';') : typeof rawSetting === 'string' ? rawSetting : '').trim();
  const sub = context.subredditName;
  const scope = inferScopeFromSubreddit(sub);
  const inferred = scope ?? inferCityFromSubreddit(sub);
  const selection = await resolveSelection(value || inferred || '', cachedOnly);
  const source = value ? 'setting' : scope ? 'inferred-scope' : inferred ? 'inferred-city' : 'none';
  return { ...selection, cityNames: selection.cities.map(city => city.name), source,
    debug: { rawSetting, normalizedSetting: value, subredditName: sub } };
}
