import { Hono } from 'hono';
import { context } from '@devvit/web/server';
import { resolveCity } from '../lib/resolveCity';
import { loadPins } from '../lib/pinStore';
import { loadLlmLog } from '../lib/llmLog';
import { DEFAULT_SYSTEM_PROMPT, EXTRACTION_RULES, MODEL, resolveSystemPrompt } from '../lib/llmExtract';
import { isViewerModerator } from '../lib/moderator';
import { loadMapTile } from '../lib/mapTiles';
import { type TileCoord } from '../../shared';

export const api = new Hono();

api.get('/config', async (c) => {
  const resolved = await resolveCity();
  return c.json(resolved);
});

api.get('/pins', async (c) => {
  const sub = context.subredditName;
  if (!sub) return c.json({ pins: [] });
  const pins = await loadPins(sub);
  return c.json({ pins });
});

api.get('/tiles/:z/:x/:y', async (c) => {
  const tile = parseTileParams(
    c.req.param('z'),
    c.req.param('x'),
    c.req.param('y'),
  );
  if (!tile) return new Response('Invalid tile coordinate', { status: 400 });

  const { cities } = await resolveCity(true);
  if (!cities.length) return new Response('No city configured', { status: 404 });

  const tileResult = await loadMapTile(tile, cities);

  if (!tileResult.ok) {
    return new Response(tileResult.message, { status: tileResult.status });
  }

  return new Response(new Blob([new Uint8Array(tileResult.bytes)]), {
    status: 200,
    headers: {
      'content-type': tileResult.contentType,
      'cache-control': tileResult.cacheControl,
    },
  });
});

// Tells the client whether to offer the moderator debug panel. The debug
// endpoints below enforce the same check themselves.
api.get('/viewer', async (c) => {
  return c.json({ isModerator: await isViewerModerator() });
});

// Returns the default prompt + the currently active prompt (override or
// default) so the moderator debug panel can show + copy them. Moderators only.
api.get('/llm-prompt', async (c) => {
  if (!(await isViewerModerator())) return c.json({ error: 'Moderators only' }, 403);
  const { prompt, source } = await resolveSystemPrompt();
  return c.json({ default: DEFAULT_SYSTEM_PROMPT, active: prompt, source, rules: EXTRACTION_RULES, model: MODEL });
});

// Inspect every LLM call (hit/miss/error, with each venue's outcome) for this
// sub. Optionally filter to a single outcome via ?outcome=miss-not-found etc.
// Moderators only: entries quote post text and the prompt setup.
api.get('/llm-log', async (c) => {
  if (!(await isViewerModerator())) return c.json({ error: 'Moderators only' }, 403);
  const sub = context.subredditName;
  if (!sub) return c.json({ entries: [], total: 0 });
  const filter = c.req.query('outcome');
  const entries = await loadLlmLog(sub);
  const filtered = filter ? entries.filter((e) => e.outcome === filter) : entries;
  const counts: Record<string, number> = {};
  for (const e of entries) counts[e.outcome] = (counts[e.outcome] ?? 0) + 1;
  return c.json({ total: entries.length, counts, entries: filtered });
});

function parseTileParams(
  rawZ: string,
  rawX: string,
  rawY: string,
): TileCoord | null {
  const z = Number(rawZ);
  const x = Number(rawX);
  const y = Number(rawY);
  if (!Number.isInteger(z) || !Number.isInteger(x) || !Number.isInteger(y)) {
    return null;
  }
  return { z, x, y };
}
