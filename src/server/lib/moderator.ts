import { context, reddit } from '@devvit/web/server';

/** True only if the user making this request moderates the current subreddit. */
export async function isViewerModerator(): Promise<boolean> {
  const subredditName = context.subredditName;
  if (!subredditName) return false;
  try {
    const username = await reddit.getCurrentUsername();
    if (!username) return false;
    const mods = await reddit.getModerators({ subredditName, username }).all();
    return mods.some((mod) => mod.username.toLowerCase() === username.toLowerCase());
  } catch (e) {
    console.warn('[moderator] check failed', e);
    return false;
  }
}
