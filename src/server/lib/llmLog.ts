import { redis } from '@devvit/web/server';
import type { LlmLogEntry } from '../../shared/llmLog';

export type { LlmLogEntry, LlmVenueLog, LlmVenueOutcome } from '../../shared/llmLog';

// Bounded JSON-blob log of every LLM call. Cheap, no list ops needed.
// Kept per-sub so the dev playtest sub doesn't pollute prod.
const MAX_ENTRIES = 500;
const key = (sub: string) => `llmlog:${sub}`;

// Backfill runs 10 extractions at once and each append is a read-modify-write
// of one blob, so parallel appends used to overwrite each other. Chain them.
let pending: Promise<void> = Promise.resolve();

export function appendLlmLog(sub: string, entry: LlmLogEntry): Promise<void> {
  pending = pending.then(() => writeEntry(sub, entry));
  return pending;
}

async function writeEntry(sub: string, entry: LlmLogEntry): Promise<void> {
  try {
    const existing = await loadLlmLog(sub);
    // Newest first; trim from the end.
    existing.unshift(entry);
    const trimmed = existing.slice(0, MAX_ENTRIES);
    await redis.set(key(sub), JSON.stringify(trimmed));
  } catch (e) {
    // Logging failures must never break the main flow.
    console.warn('[llmLog] write failed', e);
  }
}

export async function loadLlmLog(sub: string): Promise<LlmLogEntry[]> {
  const raw = await redis.get(key(sub));
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as LlmLogEntry[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function clearLlmLog(sub: string): Promise<void> {
  await redis.del(key(sub));
}
