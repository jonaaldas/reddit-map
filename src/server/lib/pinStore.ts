import { redis } from '@devvit/web/server';
import { pinKey, type Pin } from '../../shared';

// Total pins per sub, newest posts first. A post that names many venues uses
// one slot per venue, so a 30-venue post takes 30 of these.
export const MAX_PINS = 250;
const key = (sub: string) => `pins:${sub}`;

export async function loadPins(sub: string): Promise<Pin[]> {
  const raw = await redis.get(key(sub));
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as Pin[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function savePins(sub: string, pins: Pin[]): Promise<void> {
  // De-duplicate by venue id (last write wins), then keep only the most recent
  // N by createdUtc desc to bound the JSON blob. The sort is stable, so the
  // venues of one post stay in the order the model listed them.
  const unique = [...new Map(pins.map((p) => [pinKey(p), p])).values()];
  const trimmed = unique
    .sort((a, b) => b.createdUtc - a.createdUtc)
    .slice(0, MAX_PINS);
  await redis.set(key(sub), JSON.stringify(trimmed));
}

/**
 * Replaces every pin of `postId` with `pins` (all venues the latest extraction
 * found for that post). Pins from other posts are untouched.
 */
export async function replacePostPins(sub: string, postId: string, pins: Pin[]): Promise<void> {
  const id = stripThingPrefix(postId);
  const existing = await loadPins(sub);
  await savePins(sub, [...existing.filter((p) => p.postId !== id), ...pins]);
}

/** Removes every pin (venue) that came from `postId`. */
export async function removePin(sub: string, postId: string): Promise<boolean> {
  const id = stripThingPrefix(postId);
  const pins = await loadPins(sub);
  const filtered = pins.filter((p) => p.postId !== id);
  if (filtered.length === pins.length) return false;
  await savePins(sub, filtered);
  return true;
}

export async function clearPins(sub: string): Promise<void> {
  await redis.del(key(sub));
}

export function stripThingPrefix(id: string): string {
  return id.replace(/^t[0-9]+_/, '');
}
