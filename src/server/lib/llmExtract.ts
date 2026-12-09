import { context, settings } from '@devvit/web/server';
import type { MapCity } from '../../shared/mapCity';
import { type NormalizedPost } from '../../shared';
import { appendLlmLog, type LlmLogEntry, type LlmVenueLog } from './llmLog';

// Direct OpenAI call from the Devvit server. Per Reddit's docs this is the
// recommended way to add AI to a Devvit app — no apps/api hop required, just
// allowlist `api.openai.com` in `devvit.json` permissions.http.domains and
// store the key as the global secret OPENAI_API_KEY (`devvit settings set`).
// gpt-6-luna at low reasoning effort. Chosen on 2026-12-09 over gpt-4o-mini
// (deprecated by OpenAI, shuts down 2027-01-14) and gpt-5.4-mini on a 30-venue
// Lima trip report plus 5 real posts: 28/29 venues, 13/14 checked venues
// within 1 km, no wrong-city pin, ~$0.0009 per long post. gpt-4o-mini stacked
// every venue on one point; luna with no reasoning and gpt-5.4-mini pinned a
// Lima, Ohio business in Lima, Peru. It supports strict JSON-schema output
// on Chat Completions.
export const MODEL = 'gpt-6-luna';
// Luna reasons at `medium` by default; `low` kept accuracy at half the
// output tokens, while `medium` started dropping real venues.
const REASONING_EFFORT: ReasoningEffort = 'low';
const ENDPOINT = 'https://api.openai.com/v1/chat/completions';

// Long trip reports list dozens of places; 2000 chars used to cut most of them off.
const MAX_BODY_CHARS = 12_000;
// Bounds one post's share of the 250-pin store (see pinStore.MAX_PINS).
export const MAX_VENUES_PER_POST = 40;

export type ReasoningEffort = 'none' | 'low' | 'medium' | 'high';

// Default "what to look for" prompt. Mods can override it per sub via the
// `aiPromptOverride` setting. Output rules live in EXTRACTION_RULES, which is
// always appended, so an override only has to describe the kind of place.
// Both are exposed via `/api/llm-prompt` for the moderator debug panel.
export const DEFAULT_SYSTEM_PROMPT =
  'You find restaurants in Reddit posts. Only one kind of venue counts: ' +
  'restaurants whose primary cuisine is South Asian or East/Southeast Asian. ' +
  'Eligible cuisines: Indian, Pakistani, Bangladeshi, Sri Lankan, Nepali, ' +
  'Tibetan, Bhutanese, Chinese (incl. Cantonese, Szechuan, dim sum, ' +
  'hot pot), Japanese (sushi, ramen, izakaya, yakitori), Korean ' +
  '(BBQ, bibimbap, fried chicken), Thai, Vietnamese (pho, banh mi), ' +
  'Filipino, Malaysian, Indonesian, Singaporean, Burmese, Cambodian, ' +
  'Laotian, Taiwanese, Mongolian. ' +
  'NOTHING ELSE qualifies — not pan-Asian fusion spots that are ' +
  'primarily Western, not general bars/cafes, not coffee shops, not ' +
  'bakeries (unless specifically Asian bakery / bao / banh mi), not ' +
  'non-Asian restaurants. A venue is eligible only if it is primarily ' +
  'known for one of the cuisines listed above. ' +
  'Return EVERY eligible restaurant the post names, not just the first ' +
  '(e.g. "tried Xi\'an Famous Foods and then Pho 79, and the biryani at ' +
  'Karachi Kabab House was great" names three). ' +
  'Neighborhoods, generic recommendations without a venue name, ' +
  'non-Asian food and non-food posts contribute no venues.';

export const EXTRACTION_RULES =
  'Output rules. These always apply and replace any earlier instruction about ' +
  'the output format, about found/place_name fields, or about returning only ' +
  'one venue:\n' +
  '- Put EVERY specific, named venue from the post that matches the criteria ' +
  'above into the venues array, in the order they appear. Do not stop after ' +
  'the first one.\n' +
  '- A venue is a specific named place (a business, park, museum, market, ' +
  'etc.). A neighborhood, district, street, city or region on its own is not ' +
  'a venue.\n' +
  '- Set city to the exact name of the configured city the venue is in, ' +
  'copied from the list in the user message. Leave out venues that are not ' +
  'in any configured city.\n' +
  "- Give the venue's own latitude/longitude in decimal degrees, not the " +
  "city centre. They must fall inside that city's allowed range. If you do " +
  'not know where a venue is with reasonable confidence, leave it out rather ' +
  'than guessing.\n' +
  '- List each venue once, even if the post mentions it several times.\n' +
  '- If the post names no matching venue, return an empty venues array.';

/**
 * Resolves which "what to look for" prompt to use for this sub. Returns the
 * override if a mod set one, otherwise the default. EXTRACTION_RULES are
 * appended to either one when the model is called.
 */
export async function resolveSystemPrompt(): Promise<{
  prompt: string;
  source: 'override' | 'default';
}> {
  const raw = await settings.get('aiPromptOverride').catch(() => undefined);
  const override = typeof raw === 'string' ? raw.trim() : '';
  if (override.length > 0) return { prompt: override, source: 'override' };
  return { prompt: DEFAULT_SYSTEM_PROMPT, source: 'default' };
}

export type VenueHit = {
  name: string;
  city: MapCity;
  lat: number;
  lng: number;
};

export type ExtractResult =
  /** The model answered; `venues` passed the bbox check (may be empty). */
  | { ok: true; venues: VenueHit[]; log: LlmVenueLog[]; usage: TokenUsage | undefined }
  /** No answer (missing key, network/HTTP/parse error): callers keep old pins. */
  | { ok: false };

export type TokenUsage = { input: number; output: number; reasoning: number };

export type ExtractOptions = {
  model?: string;
  reasoningEffort?: ReasoningEffort | null; // null: send none (models without reasoning)
  systemPrompt?: string;
  log?: boolean;
};

type RawVenue = { name: string; city: string; lat: number; lng: number };

function responseSchema(cityNames: readonly string[]) {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['venues'],
    properties: {
      venues: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['name', 'city', 'lat', 'lng'],
          properties: {
            name: { type: 'string' },
            city: { type: 'string', enum: cityNames },
            lat: { type: 'number' },
            lng: { type: 'number' },
          },
        },
      },
    },
  };
}

export function buildUserPrompt(post: NormalizedPost, cities: readonly MapCity[]): string {
  const cityLines = cities.map((city) => {
    const [[latLo, lngLo], [latHi, lngHi]] = city.pinBounds;
    return `- "${city.name}": lat ${latLo} to ${latHi}, lng ${lngLo} to ${lngHi}`;
  });
  // Backfill scans comments with the parent post's title for context. Without
  // this note every reply would re-pin a venue named only in the title.
  const titleLine = post.id.startsWith('t1_')
    ? `Thread title (context only; this text is a reply, so do not list venues that appear only in the title): ${post.title}`
    : `Title: ${post.title}`;
  return (
    'Configured cities (copy the quoted name exactly into "city"):\n' +
    `${cityLines.join('\n')}\n\n` +
    `${titleLine}\n` +
    `Body: ${post.body.slice(0, MAX_BODY_CHARS)}`
  );
}

/**
 * One model call per post or comment, covering every configured city. Each
 * returned venue is checked against its own city's bbox; venues outside it
 * are dropped and logged. Never throws.
 */
export async function extractVenues(
  post: NormalizedPost,
  cities: readonly MapCity[],
  options: ExtractOptions = {},
): Promise<ExtractResult> {
  const model = options.model ?? MODEL;
  const writeLog = options.log ?? true;
  const baseEntry: Omit<LlmLogEntry, 'outcome'> = {
    ts: Date.now(),
    city: cities.map((city) => city.name).join(' + '),
    model,
    candidateId: post.id,
    candidateKind: post.id.startsWith('t1_') ? 'comment' : 'post',
    title: post.title.slice(0, 200),
    body: post.body.slice(0, 400),
    permalink: post.permalink,
  };
  const logEntry = async (entry: LlmLogEntry) => {
    if (writeLog) await appendEntry(entry);
  };
  const titleSlice = post.title.slice(0, 60);

  const apiKey = await getApiKey();
  if (!apiKey) {
    console.warn('[llmExtract] OPENAI_API_KEY not configured — skipping');
    await logEntry({ ...baseEntry, outcome: 'no-api-key' });
    return { ok: false };
  }

  const cityNames = [...new Set(cities.map((city) => city.name))];
  const criteria = options.systemPrompt ?? (await resolveSystemPrompt()).prompt;
  const effort = options.reasoningEffort === undefined ? REASONING_EFFORT : options.reasoningEffort;

  let res: Response;
  try {
    res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        ...(effort ? { reasoning_effort: effort } : {}),
        messages: [
          { role: 'system', content: `${criteria}\n\n${EXTRACTION_RULES}` },
          { role: 'user', content: buildUserPrompt(post, cities) },
        ],
        response_format: {
          type: 'json_schema',
          json_schema: {
            name: 'extracted_venues',
            strict: true,
            schema: responseSchema(cityNames),
          },
        },
      }),
    });
  } catch (e) {
    console.warn('[llmExtract] fetch failed', e);
    await logEntry({ ...baseEntry, outcome: 'fetch-error', errorMessage: String(e) });
    return { ok: false };
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    console.warn('[llmExtract] non-2xx', res.status, errText.slice(0, 300));
    await logEntry({
      ...baseEntry,
      outcome: 'http-error',
      errorMessage: `${res.status} ${errText.slice(0, 200)}`,
    });
    return { ok: false };
  }

  const data: unknown = await res.json().catch(() => null);
  const content = readContent(data);
  const usage = readUsage(data);
  const parsed = content === null ? null : parseVenues(content);
  if (!parsed) {
    const apiError = readApiError(data);
    console.warn('[llmExtract] unusable response', apiError ?? (content ?? '').slice(0, 200));
    await logEntry({
      ...baseEntry,
      outcome: apiError ? 'http-error' : 'parse-error',
      ...(apiError ? { errorMessage: apiError } : { llmRaw: (content ?? '').slice(0, 500) }),
    });
    return { ok: false };
  }

  const venues: VenueHit[] = [];
  const log: LlmVenueLog[] = [];
  for (const raw of parsed) {
    const entry = { name: raw.name.slice(0, 120), city: raw.city, lat: raw.lat, lng: raw.lng };
    const city = cities.find((c) => c.name === raw.city);
    if (!raw.name.trim() || !Number.isFinite(raw.lat) || !Number.isFinite(raw.lng)) {
      log.push({ ...entry, outcome: 'drop-invalid' });
      console.warn(`[llmExtract] DROP-INVALID "${titleSlice}" → ${JSON.stringify(raw).slice(0, 160)}`);
      continue;
    }
    if (!city) {
      log.push({ ...entry, outcome: 'drop-unknown-city' });
      console.warn(`[llmExtract] DROP-CITY "${titleSlice}" → ${raw.name} city="${raw.city}" is not configured`);
      continue;
    }
    if (!inBounds(city, raw.lat, raw.lng)) {
      // Reject hallucinated coordinates outside the venue's own city bbox.
      log.push({ ...entry, outcome: 'drop-bbox' });
      console.warn(
        `[llmExtract] DROP-BBOX "${titleSlice}" → ${raw.name} (${raw.lat},${raw.lng}) outside ${city.name} bbox`,
        city.pinBounds,
      );
      continue;
    }
    if (venues.length >= MAX_VENUES_PER_POST) {
      log.push({ ...entry, outcome: 'drop-over-limit' });
      console.warn(`[llmExtract] DROP-LIMIT "${titleSlice}" → ${raw.name} (more than ${MAX_VENUES_PER_POST} venues)`);
      continue;
    }
    log.push({ ...entry, outcome: 'kept' });
    venues.push({ name: raw.name.trim(), city, lat: raw.lat, lng: raw.lng });
    console.log(`[llmExtract] HIT  "${titleSlice}" → ${raw.name} (${city.name})`);
  }

  const outcome: LlmLogEntry['outcome'] = venues.length
    ? 'hit'
    : parsed.length
      ? 'drop-bbox'
      : 'miss-not-found';
  console.log(
    `[llmExtract] ${outcome.toUpperCase()} "${titleSlice}" model=${model} venues=${parsed.length} kept=${venues.length} dropped=${parsed.length - venues.length}` +
      (usage ? ` tokens in=${usage.input} out=${usage.output} reasoning=${usage.reasoning}` : ''),
  );
  await logEntry({
    ...baseEntry,
    outcome,
    venues: log,
    ...(usage ? { tokens: usage } : {}),
  });
  return { ok: true, venues, log, usage };
}

function inBounds(city: MapCity, lat: number, lng: number): boolean {
  const [[latLo, lngLo], [latHi, lngHi]] = city.pinBounds;
  return lat >= latLo && lat <= latHi && lng >= lngLo && lng <= lngHi;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readContent(data: unknown): string | null {
  if (!isRecord(data) || !Array.isArray(data.choices)) return null;
  const first: unknown = data.choices[0];
  if (!isRecord(first) || !isRecord(first.message)) return null;
  const content = first.message.content;
  return typeof content === 'string' ? content : null;
}

function readApiError(data: unknown): string | null {
  if (!isRecord(data) || !isRecord(data.error)) return null;
  return typeof data.error.message === 'string' ? data.error.message : 'unknown';
}

function readUsage(data: unknown): TokenUsage | undefined {
  if (!isRecord(data) || !isRecord(data.usage)) return undefined;
  const { prompt_tokens, completion_tokens, completion_tokens_details } = data.usage;
  if (typeof prompt_tokens !== 'number' || typeof completion_tokens !== 'number') return undefined;
  const reasoning = isRecord(completion_tokens_details) &&
    typeof completion_tokens_details.reasoning_tokens === 'number'
    ? completion_tokens_details.reasoning_tokens
    : 0;
  return { input: prompt_tokens, output: completion_tokens, reasoning };
}

export function parseVenues(content: string): RawVenue[] | null {
  let json: unknown;
  try {
    json = JSON.parse(content);
  } catch {
    return null;
  }
  if (!isRecord(json) || !Array.isArray(json.venues)) return null;
  const venues: RawVenue[] = [];
  for (const item of json.venues) {
    if (!isRecord(item)) return null;
    const { name, city, lat, lng } = item;
    if (typeof name !== 'string' || typeof city !== 'string' ||
        typeof lat !== 'number' || typeof lng !== 'number') return null;
    venues.push({ name, city, lat, lng });
  }
  return venues;
}

async function appendEntry(entry: LlmLogEntry): Promise<void> {
  const sub = context.subredditName;
  if (!sub) return;
  await appendLlmLog(sub, entry);
}

async function getApiKey(): Promise<string | null> {
  const raw = await settings.get('OPENAI_API_KEY').catch(() => undefined);
  if (typeof raw === 'string' && raw.length > 0) return raw;
  return null;
}
