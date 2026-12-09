import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const fixture = fileURLToPath(new URL('./fixtures/devvit-server.mjs', import.meta.url));
let vite;
let devvit;
let pinStore;
let llm;
let backfill;
let llmLog;
let moderator;
let shared;
before(async () => {
  vite = await createServer({
    configFile: false,
    server: { middlewareMode: true, hmr: false, watch: null, ws: false },
    resolve: { alias: { '@devvit/web/server': fixture } },
  });
  devvit = await vite.ssrLoadModule(fixture);
  pinStore = await vite.ssrLoadModule('/src/server/lib/pinStore.ts');
  llm = await vite.ssrLoadModule('/src/server/lib/llmExtract.ts');
  backfill = await vite.ssrLoadModule('/src/server/lib/backfill.ts');
  llmLog = await vite.ssrLoadModule('/src/server/lib/llmLog.ts');
  moderator = await vite.ssrLoadModule('/src/server/lib/moderator.ts');
  shared = await vite.ssrLoadModule('/src/shared/index.ts');
});
beforeEach(() => {
  devvit.resetCache();
  devvit.setSetting('OPENAI_API_KEY', 'test-key');
  devvit.reddit.getTopPosts = () => (async function* () {})();
  devvit.reddit.getComments = () => (async function* () {})();
});
after(() => vite?.close());

const SUB = 'maps_of_places_dev';
const city = (name, [south, west], [north, east]) => ({
  name, center: [(south + north) / 2, (west + east) / 2], zoom: 12, minZoom: 10, maxZoom: 13,
  bounds: [[south, west], [north, east]], pinBounds: [[south, west], [north, east]],
});
const lima = city('Lima, Peru', [-12.3, -77.2], [-11.8, -76.8]);
const bogota = city('Bogotá', [4.4, -74.3], [4.9, -73.9]);
const london = city('London', [51.3, -0.5], [51.7, 0.3]);
const cities = [bogota, london, lima];

const post = (id, title, body = '', createdUtc = 1_700_000_000) => ({
  id, title, body, permalink: `/r/${SUB}/comments/${id.slice(3)}/x/`, upvotes: 5, numComments: 2, createdUtc,
});

/** Mocks OpenAI; `answer(requestBody)` returns the venues array for that call. */
function mockOpenAi(t, answer) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, 'https://api.openai.com/v1/chat/completions');
    const body = JSON.parse(init.body);
    calls.push(body);
    const venues = answer(body);
    if (venues instanceof Response) return venues;
    return Response.json({
      choices: [{ message: { content: JSON.stringify({ venues }) } }],
      usage: { prompt_tokens: 100, completion_tokens: 20, completion_tokens_details: { reasoning_tokens: 5 } },
    });
  });
  return calls;
}

test('venue pin ids are unique per venue and stable across accents and repeats', () => {
  assert.deepEqual(shared.venuePinIds('abc', ['Cevichería Barra Maretazo', 'Tanta', 'Tanta', '!!!']), [
    'abc:cevicheria-barra-maretazo', 'abc:tanta', 'abc:tanta-2', 'abc:venue',
  ]);
  assert.equal(shared.pinKey({ postId: 'old' }), 'old');
});

test('one call per post covers every city and keeps each venue that is inside its own city', async t => {
  const calls = mockOpenAi(t, () => [
    { name: 'Kauza Restaurante', city: 'Lima, Peru', lat: -12.1219, lng: -77.0148 },
    { name: 'Tanta', city: 'Lima, Peru', lat: -12.1205, lng: -77.0301 },
    { name: 'Wrong Coords', city: 'London', lat: -12.12, lng: -77.03 },
  ]);
  const result = await llm.extractVenues(post('t3_lima1', 'I spent a week in Lima', 'Kauza, Tanta…'), cities);
  assert.equal(calls.length, 1);
  assert.ok(result.ok);
  assert.deepEqual(result.venues.map(v => [v.name, v.city.name]), [
    ['Kauza Restaurante', 'Lima, Peru'], ['Tanta', 'Lima, Peru'],
  ]);
  assert.deepEqual(result.log.map(v => v.outcome), ['kept', 'kept', 'drop-bbox']);

  const req = calls[0];
  assert.equal(req.model, llm.MODEL);
  const schema = req.response_format.json_schema.schema;
  assert.deepEqual(schema.properties.venues.items.properties.city.enum, ['Bogotá', 'London', 'Lima, Peru']);
  const user = req.messages[1].content;
  for (const c of cities) assert.ok(user.includes(`"${c.name}"`), `prompt lists ${c.name}`);
  assert.ok(req.messages[0].content.includes(llm.EXTRACTION_RULES));

  const [entry] = await llmLog.loadLlmLog(SUB);
  assert.equal(entry.outcome, 'hit');
  assert.equal(entry.city, 'Bogotá + London + Lima, Peru');
  assert.deepEqual(entry.venues.map(v => `${v.name}:${v.city}:${v.outcome}`), [
    'Kauza Restaurante:Lima, Peru:kept', 'Tanta:Lima, Peru:kept', 'Wrong Coords:London:drop-bbox',
  ]);
  assert.deepEqual(entry.tokens, { input: 100, output: 20, reasoning: 5 });
});

test('a post whose venues are all outside their cities logs drop-bbox; errors return ok=false', async t => {
  mockOpenAi(t, () => [{ name: 'Nowhere', city: 'Bogotá', lat: 0, lng: 0 }]);
  const dropped = await llm.extractVenues(post('t3_a', 'x'), cities);
  assert.ok(dropped.ok);
  assert.equal(dropped.venues.length, 0);
  t.mock.restoreAll();
  mockOpenAi(t, () => new Response('boom', { status: 500 }));
  assert.deepEqual(await llm.extractVenues(post('t3_b', 'y'), cities), { ok: false });
  const log = await llmLog.loadLlmLog(SUB);
  assert.deepEqual(log.map(e => e.outcome), ['http-error', 'drop-bbox']);
});

test('an old single-venue prompt override still gets the multi-venue output rules', async t => {
  devvit.setSetting('aiPromptOverride', 'Read the post. If it names ONE specific venue set found=true.');
  const calls = mockOpenAi(t, () => []);
  await llm.extractVenues(post('t3_c', 'z'), cities);
  const system = calls[0].messages[0].content;
  assert.ok(system.startsWith('Read the post. If it names ONE'));
  assert.ok(system.endsWith(llm.EXTRACTION_RULES));
});

test('comment candidates mark the parent title as context only', () => {
  const prompt = llm.buildUserPrompt(post('t1_c1', 'Best ramen at Ichiran?', 'Try Afuri instead'), [lima]);
  assert.match(prompt, /Thread title \(context only/);
});

test('pin store keeps every venue of a post and removePin drops all of them', async () => {
  const mk = (postId, name, createdUtc = 1) => ({
    id: `${postId}:${shared.venueSlug(name)}`, postId, title: 't', permalink: '/p', upvotes: 0,
    numComments: 0, createdUtc, hood: name, lat: 0, lng: 0,
  });
  await pinStore.savePins(SUB, [{ postId: 'legacy', title: 't', permalink: '/p', upvotes: 0, numComments: 0, createdUtc: 1, hood: 'Old', lat: 0, lng: 0 }]);
  await pinStore.replacePostPins(SUB, 't3_p1', [mk('p1', 'A'), mk('p1', 'B'), mk('p1', 'C')]);
  await pinStore.replacePostPins(SUB, 't3_p2', [mk('p2', 'D')]);
  assert.equal((await pinStore.loadPins(SUB)).length, 5);
  // Re-extracting a post replaces its venue set.
  await pinStore.replacePostPins(SUB, 't3_p1', [mk('p1', 'A'), mk('p1', 'E')]);
  assert.deepEqual((await pinStore.loadPins(SUB)).map(p => p.hood).sort(), ['A', 'D', 'E', 'Old']);
  assert.equal(await pinStore.removePin(SUB, 't3_p1'), true);
  assert.deepEqual((await pinStore.loadPins(SUB)).map(p => p.hood).sort(), ['D', 'Old']);
  assert.equal(await pinStore.removePin(SUB, 't3_p1'), false);
});

test('the 250-pin cap keeps the newest posts, so a 30-venue post pushes out the oldest pins', async () => {
  const mk = (postId, i, createdUtc) => ({
    id: `${postId}:${i}`, postId, title: 't', permalink: '/p', upvotes: 0, numComments: 0, createdUtc, hood: `v${i}`, lat: 0, lng: 0,
  });
  const old = Array.from({ length: 240 }, (_, i) => mk(`old${i}`, 0, 1000 + i));
  await pinStore.savePins(SUB, old);
  await pinStore.replacePostPins(SUB, 't3_big', Array.from({ length: 30 }, (_, i) => mk('big', i, 5000)));
  const pins = await pinStore.loadPins(SUB);
  assert.equal(pins.length, pinStore.MAX_PINS);
  assert.equal(pins.filter(p => p.postId === 'big').length, 30);
  assert.ok(!pins.some(p => p.postId === 'old0'), 'oldest pins are evicted');
});

test('backfill makes one call per candidate, pins every venue, and keeps pins it could not rescan', async t => {
  await pinStore.savePins(SUB, [
    { id: 'manual:x', postId: 'manual', title: 'not in listing', permalink: '/m', upvotes: 0, numComments: 0, createdUtc: 10, hood: 'X', lat: -12.1, lng: -77 },
    { id: 'p2:old', postId: 'p2', title: 'errors this time', permalink: '/e', upvotes: 0, numComments: 0, createdUtc: 11, hood: 'Old', lat: -12.1, lng: -77 },
    { postId: 'p1', title: 'legacy single pin', permalink: '/l', upvotes: 0, numComments: 0, createdUtc: 12, hood: 'Legacy', lat: -12.1, lng: -77 },
  ]);
  const listing = [
    { id: 't3_p1', title: 'Lima trip', body: 'Kauza, Tanta', permalink: '/r/x/p1', score: 3, numberOfComments: 0, createdAt: new Date(2e12) },
    { id: 't3_p2', title: 'broken', body: '', permalink: '/r/x/p2', score: 1, numberOfComments: 0, createdAt: new Date(2e12) },
  ];
  devvit.reddit.getTopPosts = () => (async function* () { yield* listing; })();
  const calls = mockOpenAi(t, body => {
    const user = body.messages[1].content;
    if (user.includes('broken')) return new Response('rate limited', { status: 429 });
    return [
      { name: 'Kauza Restaurante', city: 'Lima, Peru', lat: -12.12, lng: -77.01 },
      { name: 'Tanta', city: 'Lima, Peru', lat: -12.12, lng: -77.03 },
      { name: 'Kauza Restaurante', city: 'London', lat: -12.12, lng: -77.01 },
    ];
  });
  const result = await backfill.backfillSubreddit(SUB, cities, 100);
  assert.equal(calls.length, 2, 'one call per unique candidate, not per city');
  assert.equal(result.matched, 1);
  assert.equal(result.pinsWritten, 2);
  const pins = await pinStore.loadPins(SUB);
  assert.deepEqual(pins.map(p => p.id ?? p.postId).sort(), ['manual:x', 'p1:kauza-restaurante', 'p1:tanta', 'p2:old']);
  assert.ok(pins.every(p => p.postId !== 'p1' || p.permalink === '/r/x/p1'));
});

test('debug endpoints are moderator-only', async () => {
  devvit.reddit.getCurrentUsername = async () => 'someone';
  devvit.reddit.getModerators = () => ({ all: async () => [] });
  assert.equal(await moderator.isViewerModerator(), false);
  devvit.reddit.getModerators = ({ username }) => ({ all: async () => [{ username }] });
  assert.equal(await moderator.isViewerModerator(), true);
  devvit.reddit.getCurrentUsername = async () => undefined;
  assert.equal(await moderator.isViewerModerator(), false);
  devvit.reddit.getCurrentUsername = async () => { throw new Error('no user'); };
  assert.equal(await moderator.isViewerModerator(), false);
});

test('/api/llm-log and /api/llm-prompt return 403 to non-moderators and data to moderators', async () => {
  const { api } = await vite.ssrLoadModule('/src/server/routes/api.ts');
  devvit.reddit.getCurrentUsername = async () => 'viewer';
  devvit.reddit.getModerators = () => ({ all: async () => [] });
  for (const path of ['/llm-log', '/llm-prompt']) assert.equal((await api.request(path)).status, 403);
  assert.deepEqual(await (await api.request('/viewer')).json(), { isModerator: false });
  devvit.reddit.getModerators = ({ username }) => ({ all: async () => [{ username }] });
  assert.deepEqual(await (await api.request('/viewer')).json(), { isModerator: true });
  assert.equal((await api.request('/llm-log')).status, 200);
  const prompt = await (await api.request('/llm-prompt')).json();
  assert.equal(prompt.source, 'default');
  assert.equal(prompt.rules, llm.EXTRACTION_RULES);
});

test('parallel log appends are not lost', async () => {
  await Promise.all(Array.from({ length: 25 }, (_, i) => llmLog.appendLlmLog(SUB, { ts: i, outcome: 'miss-not-found' })));
  assert.equal((await llmLog.loadLlmLog(SUB)).length, 25);
});
