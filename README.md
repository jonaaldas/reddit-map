# Maps of Places

Maps of Places turns places mentioned in community posts and comments into pins on a shared map. A post that names several places gets a pin for each one, and each pin opens the discussion it came from. Readers can scroll past the inline preview or select **Explore map** to pan and zoom.

## Set up a community map

1. Open the installed app’s settings and enter a city under **Map cities**. For example, **London** is a built-in city that works without an external city lookup. Separate cities with commas or semicolons. For example, enter `Riobamba, Quito, Cuenca` for three cities, or `Ambato, Ecuador; Austin, TX` to qualify each city. If this field is empty, the app tries to infer a built-in city from the community name.
2. Choose what to map. The default instructions look for named Asian restaurants. To change that, describe the places to look for under **AI system prompt (override)**.
3. Installation creates a map post and attempts to pin it in the community. To create another, select **Create a new Maps of Places post** in the community menu.
4. After setting or changing cities, select **Maps of Places: re-scan top posts**. This scans top posts and their comments in the background. New posts are checked as they arrive. A configured map can display zero pins until a discussion matches the instructions.

The server uses a developer-managed OpenAI key and makes one extraction request per post or comment, covering every configured city. Places whose coordinates fall outside their city are discarded. Moderators can open a **Debug** panel on the map to see each extraction result and the active instructions; other viewers don’t see it, and the server refuses its data to non-moderators. Moderators can clear their community’s pins and extraction log separately from the community menu. The app retains up to 250 pins per community, keeping the newest posts.

## Fetch Domains

- `api.openai.com` receives the extraction instructions, the configured cities and their coordinate bounds, the post title, and up to 12,000 characters of post or comment body to identify the places it names and their coordinates.
- `photon.komoot.io` receives a moderator-entered city search when no preset or cached result exists. Include the state or country to distinguish cities with the same name. The server caches successful matches in Redis.
- `tile.openstreetmap.org` receives tile coordinates and zoom level from the app server. The server caches the resulting map images for seven days.

## Test the app

Run `npm run dev -- r/maps_of_places_dev` to start a Devvit playtest. Wait for **Playtest ready** and open the URL printed by the CLI. To check the moderator flow, create a map post from the community menu, select **Explore map**, and verify that the configured city and zoom controls appear. When a pin is present, select it to open the source discussion.

## Team and contact

Max Cordova (u/bookflow) works on product and community outreach, Jona (u/Jonaaldas) on development, and Hana (u/HLWriter) on operations and UX. For support or a removal request, [message the developer](https://www.reddit.com/message/compose/?to=Jonaaldas).

## App policies

- [Terms of Service](https://redditmaps.com/terms)
- [Privacy Policy](https://redditmaps.com/privacy)
