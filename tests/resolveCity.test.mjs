import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const fixture = fileURLToPath(new URL('./fixtures/devvit-server.mjs', import.meta.url));
let vite;
let resolveSelection;
let resetCache;
before(async () => {
  vite = await createServer({
    configFile: false,
    server: { middlewareMode: true, hmr: false, watch: null, ws: false },
    resolve: { alias: { '@devvit/web/server': fixture } },
  });
  ({ resolveSelection } = await vite.ssrLoadModule('/src/server/lib/resolveCity.ts'));
  ({ resetCache } = await vite.ssrLoadModule(fixture));
});
beforeEach(() => resetCache());
after(() => vite?.close());

function city(name, state, country, countrycode, coordinates) {
  return { properties: { name, state, country, countrycode }, geometry: { coordinates } };
}
const riobamba = city('Riobamba', 'Chimborazo', 'Ecuador', 'EC', [-78.65, -1.67]);
const cuenca = city('Cuenca', 'Azuay', 'Ecuador', 'EC', [-79, -2.9]);
const ambato = city('Ambato', 'Tungurahua', 'Ecuador', 'EC', [-78.62, -1.24]);
const austin = city('Austin', 'Texas', 'United States', 'US', [-97.74, 30.27]);

function mockPhoton(t, answers) {
  const queries = [];
  t.mock.method(globalThis, 'fetch', async url => {
    const endpoint = new URL(url);
    assert.equal(endpoint.origin, 'https://photon.komoot.io');
    const query = endpoint.searchParams.get('q');
    queries.push(query);
    const feature = answers[query];
    return Response.json({ features: feature ? [feature] : [] });
  });
  return queries;
}

const names = selection => selection.cities.map(city => city.name.split(',')[0]);

test('resolves the reported three-city list and replays it from cache for tile requests', async t => {
  const queries = mockPhoton(t, { Riobamba: riobamba, Cuenca: cuenca });
  const input = 'Riobamba, Quito, Cuenca';
  const selected = await resolveSelection(input);
  assert.deepEqual(names(selected), ['Riobamba', 'Quito', 'Cuenca']);
  assert.ok(!queries.includes(input));
  const onlineQueries = queries.length;
  assert.deepEqual(await resolveSelection(input, true), selected);
  assert.equal(queries.length, onlineQueries);
});

test('uses separate cities if Photon misses the pair or returns a loose match', async t => {
  mockPhoton(t, { Riobamba: riobamba, Cuenca: cuenca, 'Cuenca, Riobamba': cuenca });
  assert.deepEqual(names(await resolveSelection('Riobamba, Cuenca')), ['Riobamba', 'Cuenca']);
  assert.deepEqual(names(await resolveSelection('Cuenca, Riobamba')), ['Cuenca', 'Riobamba']);
});

test('keeps country and state qualifiers attached even inside a comma list', async t => {
  mockPhoton(t, { 'Ambato, Ecuador': ambato, 'Austin, TX': austin });
  for (const input of ['Ambato, Ecuador; Austin, TX', 'Ambato, Ecuador, Austin, TX']) {
    assert.deepEqual(names(await resolveSelection(input)), ['Ambato', 'Austin']);
  }
});

test('accepts a state and country together and preserves unspaced qualified cache keys', async t => {
  const queries = mockPhoton(t, { 'Austin,TX': austin });
  const input = 'Austin,TX, USA, Quito';
  const selected = await resolveSelection(input);
  assert.deepEqual(names(selected), ['Austin', 'Quito']);
  assert.deepEqual(await resolveSelection(input, true), selected);
  assert.deepEqual(queries, ['Austin,TX']);
});

test('reports just the first missing city and returns no partial selection', async t => {
  mockPhoton(t, { Riobamba: riobamba, 'Riobamba, Bad': riobamba });
  for (const input of ['Riobamba, Bad', 'Bad, Quito, Cuenca', 'Quito, Bad, Cuenca']) {
    assert.deepEqual(await resolveSelection(input), {
      cities: [],
      error: 'Couldn’t find “Bad”. Try the city name followed by its state or country.',
    });
  }
});

test('preserves presets, aliases, scopes, order and deduplication without contacting Photon', async t => {
  const queries = mockPhoton(t, {});
  assert.deepEqual(names(await resolveSelection('nyc, London; London + Quito\nAndes')), [
    'New York City', 'London', 'Quito', 'Bogotá',
  ]);
  assert.deepEqual(queries, []);
});

test('a cache-only miss reports unavailability without making a network request', async t => {
  const queries = mockPhoton(t, {});
  assert.deepEqual(await resolveSelection('Ambato, Ecuador', true), {
    cities: [], error: 'City search is temporarily unavailable. Try again shortly.',
  });
  assert.deepEqual(queries, []);
});
