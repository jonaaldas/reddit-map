import { context, redis, settings } from '@devvit/web/server';
import { expandToCities, inferCityFromSubreddit, inferScopeFromSubreddit } from '../../shared';
import { presetCity, type MapCity } from '../../shared/mapCity';
import { geocodeCity } from './geocodeCity';

type Selection = { cities: MapCity[]; error?: string };
const lookupUnavailable = 'City search is temporarily unavailable. Try again shortly.';

// A missing cache entry is different from a cached Photon "no match" (null).
async function lookupCity(query: string, cachedOnly: boolean): Promise<MapCity | null | undefined> {
  const key = 'geocode:photon:v1:' + query.toLowerCase().replace(/\s+/g, ' ');
  const cached = await redis.get(key);
  if (cached != null) return JSON.parse(cached);
  if (cachedOnly) return undefined;

  const city = await geocodeCity(query);
  await redis.set(key, JSON.stringify(city), city ? {} : { expiration: new Date(Date.now() + 300_000) });
  return city;
}

const placeNames = new Intl.Collator('en', { sensitivity: 'base' });
const countryNames = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });

// Photon labels contain full state names even when the query uses a postal code.
const stateCodes = new Map(Object.entries({
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California',
  CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', DC: 'District of Columbia',
  FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois',
  IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana',
  ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota',
  MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada',
  NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York',
  NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon',
  PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota',
  TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia',
  WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
  AB: 'Alberta', BC: 'British Columbia', MB: 'Manitoba', NB: 'New Brunswick',
  NL: 'Newfoundland and Labrador', NS: 'Nova Scotia', NT: 'Northwest Territories',
  NU: 'Nunavut', ON: 'Ontario', PE: 'Prince Edward Island', QC: 'Quebec',
  SK: 'Saskatchewan', YT: 'Yukon',
}));

function countryName(value: string): string | undefined {
  const code = value.toUpperCase();
  if (code === 'USA') return countryNames.of('US');
  if (code === 'UK') return countryNames.of('GB');
  if (/^[A-Z]{2}$/.test(code)) return countryNames.of(code);
}

function matchesRegion(region: string, qualifier: string): boolean {
  const alternatives = [qualifier, stateCodes.get(qualifier.toUpperCase()), countryName(qualifier)];
  const fullName = countryName(region) ?? region;
  return alternatives.some(name => name !== undefined && (
    placeNames.compare(region, name) === 0 || placeNames.compare(fullName, name) === 0
  ));
}

export async function resolveSelection(value: string, cachedOnly = false): Promise<Selection> {
  const cities: MapCity[] = [];
  try {
    for (const entry of value.split(/[;\n]|\s+\+\s+/)) {
      const presets = expandToCities(entry);
      if (presets) {
        cities.push(...presets.map(presetCity));
        continue;
      }

      const parts = entry.split(',').filter(part => part.trim());
      for (let i = 0; i < parts.length; i++) {
        const locality = parts[i]!.trim();
        const next = parts[i + 1]?.trim();
        if (locality.length > 200) return { cities: [], error: 'Use a shorter city name.' };

        // Only probe adjacent parts. A fuzzy Photon hit that ignores the second
        // city must not turn a list into a single pin area.
        if (next && !expandToCities(next)) {
          const query = parts.slice(i, i + 2).join(',').trim();
          if (query.length <= 200) {
            const qualified = await lookupCity(query, cachedOnly);
            const regions = qualified?.name.split(', ').slice(1) ?? [];
            if (qualified && regions.some(region => matchesRegion(region, next))) {
              cities.push(qualified);
              i++;
              // A qualified label can also be pasted as "city, state, country".
              const country = parts[i + 1]?.trim();
              if (country && regions.length === 2 &&
                  matchesRegion(regions[0]!, next) && matchesRegion(regions[1]!, country)) i++;
              continue;
            }
          }
        }

        const localPresets = expandToCities(locality);
        if (localPresets) {
          cities.push(...localPresets.map(presetCity));
          continue;
        }
        const city = await lookupCity(locality, cachedOnly);
        if (city === undefined) return { cities: [], error: lookupUnavailable };
        if (!city) return { cities: [], error: `Couldn’t find “${locality}”. Try the city name followed by its state or country.` };
        cities.push(city);
      }
    }
  } catch (error) {
    console.warn('City lookup failed', error);
    return { cities: [], error: lookupUnavailable };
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
