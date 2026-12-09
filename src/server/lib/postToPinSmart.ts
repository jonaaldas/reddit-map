import type { MapCity } from '../../shared/mapCity';
import { type NormalizedPost, type Pin, venuePinIds } from '../../shared';
import { extractVenues, type VenueHit } from './llmExtract';
import { stripThingPrefix } from './pinStore';

/** One pin per venue, each linking back to the post or comment it came from. */
export function venuesToPins(post: NormalizedPost, venues: readonly VenueHit[]): Pin[] {
  const postId = stripThingPrefix(post.id);
  const ids = venuePinIds(postId, venues.map((venue) => venue.name));
  return venues.map((venue, i) => ({
    id: ids[i] ?? `${postId}:${i}`,
    postId,
    title: post.title,
    permalink: post.permalink,
    upvotes: post.upvotes,
    numComments: post.numComments,
    createdUtc: post.createdUtc,
    hood: venue.name,
    lat: venue.lat,
    lng: venue.lng,
    city: venue.city.name,
  }));
}

/**
 * LLM-only extraction: one call covering every configured city. Returns a pin
 * for each venue that passed its city's bbox check (empty when none did), or
 * null when the model could not be asked or answered unusably.
 */
export async function postToPins(
  post: NormalizedPost,
  cities: readonly MapCity[],
): Promise<Pin[] | null> {
  const result = await extractVenues(post, cities);
  if (!result.ok) return null;
  return venuesToPins(post, result.venues);
}
