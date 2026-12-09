// A Pin is one venue named in a Reddit post or comment. A post that names
// several venues produces several pins that share `postId`.
// Stored in Devvit redis as JSON, served to the iframe over /api/pins.

export type Pin = {
  /** Unique per venue: `${postId}:${venue slug}`. Missing on pins stored before multi-venue support. */
  id?: string;
  postId: string;       // post or comment id without the t3_/t1_ prefix
  title: string;
  permalink: string;
  upvotes: number;
  numComments: number;
  createdUtc: number;   // seconds since epoch
  hood: string;         // venue name
  lat: number;
  lng: number;
  /** Which city the venue was matched against. Optional for back-compat. */
  city?: string;
};

export type PinsResponse = { pins: Pin[] };

/** Older stored pins have no `id`; they were one per post, so the post id identifies them. */
export function pinKey(pin: Pin): string {
  return pin.id ?? pin.postId;
}

export function venueSlug(name: string): string {
  const slug = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'venue';
}

/** Gives each venue of one post a distinct id, even if two venues share a name. */
export function venuePinIds(postId: string, names: readonly string[]): string[] {
  const used = new Set<string>();
  return names.map((name) => {
    const base = `${postId}:${venueSlug(name)}`;
    let id = base;
    for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
    used.add(id);
    return id;
  });
}
