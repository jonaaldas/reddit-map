# Maps of Places Privacy Policy

Last updated December 9, 2026

Maps of Places reads community discussions to identify venues and display them on a map. The locations come from the city settings and the places mentioned in those discussions. The app does not request your device location.

## Community content

The app processes new posts and can scan top posts and their comments when installed or when a moderator requests a scan. A moderator can also import discussions from another community for a demo. Matching pins and diagnostic excerpts from an import can be available in the destination community.

The app reads the post or comment ID, title (the parent post title for a comment), body text, source link, score, creation time and, for posts, comment count. A source link can lead readers to the author. Text that someone includes in a discussion or moderator prompt can itself contain identifying information.

## What leaves the app server

| Service | Why it is contacted and what it receives |
| --- | --- |
| OpenAI (`api.openai.com`) | To identify venues, the server makes one request per post or comment to the `gpt-6-luna` model. It sends the active extraction instructions, the name and allowed coordinate range of every configured city, the post title (for a comment, the parent post title as context) and up to 12,000 characters of post or comment body. The instructions can include a moderator’s custom prompt. OpenAI returns a list of every named venue it finds in the text, each with a place name, one of the configured cities and coordinates. The app keeps up to 40 venues per post or comment and discards any venue whose coordinates fall outside its city. The server authenticates with an API key held in the platform’s secret app settings. |
| Photon (`photon.komoot.io`) | To resolve a city that has no preset or cached result, the server sends the moderator-entered city search text, which may include a state or country, with fixed search options. Photon returns a place name and geographic data. |
| OpenStreetMap (`tile.openstreetmap.org`) | To draw an uncached map area, the server requests an image by zoom level and tile coordinates. Those coordinates identify the area of the map being viewed. The viewer’s browser requests the tile from the app. |

The Photon and tile requests identify Maps of Places in the server’s User-Agent header. Neither request includes discussion text or a viewer account identifier as a separate field.

## What the app keeps

Moderators’ configuration, including city selections and custom instructions, is stored in platform settings. The app uses the platform’s Redis storage for the following records.

| Record | Contents and retention |
| --- | --- |
| Map pins | One pin per venue, so a post or comment that names several venues has several pins (up to 40). Up to 250 pins per community, keeping the most recent by source creation time, so pins from older discussions are removed first. Each pin includes a venue ID, the source ID, link and title, score, comment count, creation time, city, place label and coordinates. A scan replaces the pins of each discussion it processes successfully and keeps all other pins. Pins have no time-based expiry. |
| Extraction diagnostics | Up to 500 recent attempts per community, including misses and failures. Each can contain a timestamp, the configured cities, the model name, source ID, content type, link, up to 200 characters of title and 400 characters of body, outcome, each venue the model returned (name, city, coordinates and whether it was kept or discarded), token counts, unparseable model output and error details. Older entries roll off as new ones arrive. There is no time-based expiry. Only moderators of the community can view these entries and the active extraction instructions: the map shows its debug panel only to moderators, and the server refuses both to anyone else. To decide this, the server checks the viewer’s username against the community’s moderator list; the result is not stored. |
| City searches | A normalized copy of the query is the cache key. Successful matches store the city label, center, bounds and zoom settings without a set expiry. A search that returns no match is cached for five minutes. |
| Map tiles | Image data is cached by zoom level and tile coordinates with a seven-day expiry. |

The hosting platform also handles operational logs. Depending on the operation, these can include community and city names, scan counts, title excerpts, matched and discarded places with their coordinates, token counts, snippets of model output and provider errors. The Redis limits above apply to app storage. Hosting logs and external providers have their own retention practices.

## Corrections and removal

When the app receives a deletion event for a post in its installed community, it removes every pin from that post. This does not automatically clear diagnostic excerpts, comment pins or copies imported into another community. Moderators have separate actions to clear all pins and to clear the extraction log for their installation. Clearing app data does not delete the original discussion.

For a privacy question or removal request, privately message the developer, **u/Jonaaldas**, or contact the moderators of the community displaying the map. Include the community name and source link. You do not need to repeat sensitive text in your request.
