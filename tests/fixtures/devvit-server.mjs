// Only the Devvit services used by the city settings resolver.
export const context = { subredditName: 'maps_of_places_dev' };
export const settings = { get: async () => undefined };

const values = new Map();
export const redis = {
  get: async key => values.get(key),
  set: async (key, value) => values.set(key, value),
};
export function resetCache() {
  values.clear();
}
