// Only the Devvit services used by the code under test.
export const context = { subredditName: 'maps_of_places_dev' };

const settingValues = new Map();
export const settings = { get: async key => settingValues.get(key) };
export function setSetting(key, value) {
  settingValues.set(key, value);
}

const values = new Map();
export const redis = {
  get: async key => values.get(key),
  set: async (key, value) => values.set(key, value),
  del: async key => values.delete(key),
};

// Tests replace these per case.
export const reddit = {
  getCurrentUsername: async () => undefined,
  getModerators: () => ({ all: async () => [] }),
  getTopPosts: () => (async function* () {})(),
  getComments: () => (async function* () {})(),
};

export function resetCache() {
  values.clear();
  settingValues.clear();
}
