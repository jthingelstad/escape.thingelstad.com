# Escaping Things — Project Reference

## Project Overview

Escaping Things is a static Eleventy site for the Escaping Things escape room team at `escape.thingelstad.com`.

The project now builds from a normalized catalog kept in Grist (Airtable until December 2026), not from a single committed `rooms.json` export.

## Stack

- Eleventy v3
- Nunjucks templates
- Plain CSS and vanilla JavaScript
- Eleventy Image responsive image transforms
- Leaflet + MarkerCluster on the map page
- Chart.js on the stats page
- Tinylytics for analytics and kudos: one tag in `src/_includes/base.njk`, `<script defer src="https://tinylytics.app/js/script.js" data-site="jDupbLUKfFyNMs5d5WjD">` (since 2026-11-02; the old `/embed/<id>.js?kudos=…&hits&countries&events` URL is gone). Kudos, hits, countries and events are set in the site's Tinylytics dashboard settings, not in the URL. The script counts `pushState`/`replaceState`/`popstate` itself, so the rooms and map filters' history entries count as views; nothing here re-injects it. `tests/e2e/built-site.cjs` fails on a page without exactly one such tag or with the old embed.
- S3 and CloudFront for hosting (see "S3 and CloudFront"; GitHub Pages until 2026-10-26)

## Development

```bash
npm install
npm start
npm run build
npm run sync
npm test
npm run test:e2e   # after a build: checks _site against the S3 deploy's rules
```

## Data Model

Raw snapshots of the Grist tables, in Airtable's record shape, are committed under `src/_data/airtable/`:

- `companies.json`
- `locations.json`
- `themes.json`
- `players.json`
- `awards.json`
- `trips.json`
- `lists.json`
- `listItems.json`
- `rooms.json`
- `experiences.json`

`src/_data/catalog.js` builds the normalized site catalog from those snapshots using `lib/catalog.js`.

The normalized catalog exposes:

- `rooms`
- `companies`
- `locations`
- `themes`
- `players`
- `awards`
- `trips`
- `lists`
- `listItems`
- `experiences`
- `featured.players`
- `featured.trips`
- lookup maps by Airtable ID, canonical slug, legacy room ID, and public room number

Player `roomIds` retain every visible linked room so scheduled rooms remain available for planning and filtering. Player `playedRoomIds` and `roomCount` exclude scheduled rooms; scheduled rooms must not affect player histories, win rates, or team statistics.

## Room Model

Public room objects are normalized with:

- `number` — contiguous public room number derived from chronological catalog order
- `id` / `legacyId` — optional legacy Airtable `Room ID`, retained for old URL redirects
- `airtableId`
- `slug` — canonical `YYYY-MM-DD/room-name` route key
- `legacySlug` — optional old `Room ID` route key
- `game`
- `date`
- `createdAt` / `modifiedAt` — Airtable timestamps used for feed freshness
- `status`
- `timeLeft`
- `officialUrl` — fallback `Room URL -> Location URL -> Company URL`
- `blogUrl`
- `mortyId`
- `photo`
- `notes`
- `commentary`
- `company`
- `location`
- `players`
- `awards`
- `trips`
- `lists`
- `themes`
- `experiences`
- `ratingSummary`

Hidden rooms are excluded from all public collections and counts.

## Featured Model

Featured pages exist only for records with Airtable `Featured = true`:

- `/player/{slug}/`
- `/trip/{slug}/`

Non-featured players and trips remain metadata and should link to filtered list views.
Awards and themes are always metadata (no standalone pages) and link to filtered list views.
Awards carry `organization`, `year`, `awardName`, and `awardLink` fields reflecting external recognition programs.

Lists are always public and have standalone pages:

- `/lists/`
- `/list/{slug}/`

Lists can be standalone or attached to a player or trip. Rooms can belong to zero or more lists.

## Search

Pagefind provides site-wide text search, accessible from any page via the nav search button, `/`, or `⌘K`/`Ctrl+K`. It indexes only detail pages with `data-pagefind-body` (room detail, featured player/award/trip, list detail). All index/listing pages use `data-pagefind-ignore`. Player names in room detail pages are excluded from the Pagefind index via `data-pagefind-ignore` to avoid noisy results.

`/search/?q={query}` is the durable, shareable search route. Keep the global overlay for quick keyboard access and use the standalone route for copied or deep-linked queries.

## Filtering

Filtering is typed and URL-driven via dropdown controls. There is no free-text search on the rooms or map pages — Pagefind handles text search site-wide. Both pages share the same URL parameter names. The rooms page filter dimensions are:

- `player`
- `award`
- `theme`
- `trip`
- `list`
- `country`
- `year`
- `status`

The map page uses a reduced filter set: `country`, `trip`, `list`, `year`, `status`.

Both filter panels start collapsed when no URL filters are present, and expand automatically when the page loads with active filters.

Rooms also preserve `sort` in the URL; the map preserves the selected popup as `room`. Filter changes create browser-history entries. Detail links add a validated `from` parameter so Back links and previous/next room navigation retain catalog, map, list, trip, or player context.

The old tag model and the old `q` omnibox search are gone and should not be reintroduced.

## Key Files

- `lib/catalog.js` — normalization logic
- `src/_data/catalog.js` — loads the catalog for Eleventy
- `src/_data/filters.js` — filter option data
- `src/_data/roomDetail.js` — detail-page derived data
- `src/_data/roomIndex.js` — inlined room data for list and map
- `lib/open-data.js` — `/rooms.json` and `/llms.txt`
- `src/_data/listPages.js` — standalone list page data
- `src/_data/playerPages.js` — featured player page data
- `src/_data/publicSlugs.json` — durable featured player/trip slugs by Airtable record ID
- `src/_data/tripPages.js` — featured trip page data
- `src/_includes/room-card.njk` — room card component
- `src/_includes/filter-bar.njk` — shared typed filters (list page only; map has inline filters)
- `src/_includes/entity-chips.njk` — shared entity chip rendering
- `src/js/data.js` — shared client helpers and filter state
- `src/js/list.js` — rooms page filtering (sorted by date, newest first)
- `src/js/map.js` — map filtering and popup rendering
- `src/js/room.js` — validated detail-page return context
- `src/js/search.js` — standalone Pagefind query/deep-link state
- `src/js/trip.js` — featured trip route map

## Routes

- `/` — home
- `/rooms/` — typed room browser
- `/map/` — map view
- `/search/` — shareable Pagefind search
- `/stats/` — charts and summary stats
- `/trips/` — featured trip index
- `/players/` — team roster and featured player index
- `/lists/` — all public lists
- `/list/{slug}/` — standalone list pages
- `/room/{date}/{room-slug}/` — canonical room detail pages
- `/room/{legacy-id-slug}/` — redirect-only compatibility routes
- `/featured/` — redirect-only: the hub retired 2026-12-07 and 301s to `/`, whose "Trips and players" section shows the same
- `/feed.xml` — Atom feed
- `/feed.json` — JSON Feed 1.1 of the same entries
- `/rooms.json` — every played room as open data
- `/llms.txt` — the site for agents and LLMs
- `/sitemap.xml`

The Atom feed includes only the 25 most recent non-scheduled rooms. Feed entries should read as narrative activity updates and point readers to room detail pages; exhaustive catalog metadata belongs on the site, not in feed content. The JSON Feed renders the same entries from the same `src/_includes/feed-entry-content.njk`, so the two never drift.

`/rooms.json` and `/llms.txt` are built by `lib/open-data.js` (through `src/_data/openData.js`) from the normalized catalog: played rooms only, newest first, no Airtable IDs. They leave out room photos on purpose, since `robots.txt` keeps `/images/rooms/` away from crawlers; the pages and both feeds still show photos to people. The published `/rooms.json` is an output, not a source: the site still builds from the Airtable snapshots.

**`/rooms.json` is a contract** (2026-12-06). The thingelstad.com MCP (`../mcp.thingelstad.com`, its `escape_rooms`, `escape_room` and `escape_stats` tools) reads it, keeps it 15 minutes, and refuses a `version` it does not know. The file carries `version: 1` (`ROOMS_EXPORT_VERSION` in `lib/open-data.js`), and `tests/open-data.test.cjs` pins every field the MCP reads, on the built file too. Adding a field is free. Renaming or removing one, changing its type or what it means, or changing the order (newest first, by date then room number) is a new version, made in step with the MCP: the MCP learns the new version first, then this file moves to it. `escape_stats` reproduces the stats page from this file, so a change to `src/_data/stats.js` is a change the MCP has to make too (its `test/support/escape-stats-expected.json` is computed by this repo's code). The stats page, the footer and `llms.txt` (its `## MCP` section) say Escaping Things is in the MCP; the stats page and `llms.txt` also say connecting needs a Weekly Thing subscription (the footer link is too short to). The page links carry `?ref=escape-stats` and `?ref=escape-footer`. The file trims what Airtable kept as typed (2026-12-06, after the theme `"Middle East "`): every structured string (names, themes, places, links) is trimmed, free text (notes, commentary, review comments) loses its trailing whitespace only, and whitespace alone is `null`. That is not a field change, so it stays version 1; the test fails on any stray space in the built file.

`/llms.txt` keeps the shape the llmstxt.org reference parser reads: prose only above the first `##` heading, and under every heading only `- [name](url): note` lines with one link each (a line without a link stops the parser, and a second link is dropped). Names turn `[` `]` into parentheses. `tests/llms-shape.cjs` holds the check, and `tests/open-data.test.cjs` runs it on the built file.

`/sitemap.xml` gives every page a `<lastmod>` saying when what it shows last changed (2026-10-28), never the build time or the sync's commit: `lib/lastmod.js` (through `src/_data/lastmod.js`) takes a room's newest Airtable timestamp across the room, its experiences, its location and company and the list items holding it; a trip, player or list page the record's creation time and its rooms; an index page its template's last commit or its newest item (the build jobs check out full history for the template dates). Players, trips and lists have no "Modified at" field in Airtable, so an edit to one of their own fields alone does not move the date. `tests/lastmod.test.cjs` and `tests/e2e/built-site.cjs` pin it.

The head advertises only the two feeds (and `llms.txt`). `/rooms.json` is open data, not a feed, so it has no `rel=alternate`: `application/json` is JSON Feed 1.0's discovery type, and a reader could offer it as a feed. `llms.txt` names it.

Played rooms are h-entries (IndieWeb microformats), using the same `isPlayed` test and noon-UTC `playedAt` date as the feeds (`lib/feed.js`, also Eleventy filters). A room page's hero is the h-entry: `p-name` on the h1, `dt-published` on the date's `<time>`, the commentary and notes as `e-content`, and the sentence `summarizeRoom` writes for the room's feed entry as `p-summary`, so a room with no write-up still has a summary. The home page `<main>` and the `/rooms/` grid are h-feeds, with an h-entry for each played room's card (`roomCard(room, { entry: true })`). Up Next cards, a room page's related rooms, and the trip, player and list pages carry no microformats. The `u-url` is a `<data>` holding the clean room address, because card links carry `?from=`. It sits inside the date's `<time>`, as does the `p-summary` `<data>` on room pages; neither holds text, and neither goes in a heading: headings use `text-wrap: balance`, and an element inside one changes where Chrome breaks the line. There is no author property yet; who the author is waits on Jamie's call (open-web audit P13). `tests/microformats.test.cjs` pins all of this.

## S3 and CloudFront

The site moved from GitHub Pages to S3 and CloudFront on 2026-10-26 (Jamie: "Approved: move
escape.thingelstad.com to S3 and CloudFront with real 301 redirects, Pages kept until DNS cutover"),
copying the pattern weekly.thingelstad.com shipped the same day. The `escape` record is a CNAME to the
distribution's `cloudfront.net` name; once it moved, the Pages deploy and `src/CNAME` went. Escaping Things shares the domain, not
the publishing system, and is not in the sites strip: the stacks say so in their descriptions and are
tagged `Project=escape`, and nothing in WT Builder or librarian-thing touches them.

Three stacks, generated by `infra/templates.mjs` into `infra/generated/` (`npm run infra:generate`; a
unit test fails when the committed JSON is stale) and deployed **from this Mac as the cloud-engineer
identity** with `npm run infra -- certificate|site|delivery` (`--plan` prints the change set and stops).
`infra/deployment.json` records their names, tags and outputs.

- `escape-certificate`: the ACM certificate, validated by a CNAME. That record and the `escape` record
  are code in the Route 53 zone stack, `projects-sysadmin/config/dns-thingelstad-com-stack.yaml` (at
  Namecheap until the zone moved): change them there, never in a console.
  Keep the validation record: renewal needs it. ACM checks CAA along the `escape` record's CNAME chain,
  and GitHub's CAA refuses Amazon, so while `escape` pointed at `jthingelstad.github.io` no certificate
  could issue. Jamie deleted the record for the validation (a short outage), letting the check fall
  through to `thingelstad.com`'s CAA, which allows `amazon.com`, then pointed it at CloudFront.
- `escape-site`: a private, versioned bucket (old versions kept 90 days) behind CloudFront with origin
  access control; AWS's CachingOptimized policy (no query string in the key, so filter URLs and `?ref=`
  share one copy of a page); security headers, a Content-Security-Policy (`CONTENT_SECURITY_POLICY` in `infra/templates.mjs`: it names every outside host a page loads from, so a new one needs the policy changed and the stack deployed first; the built-site test fails until then) plus `Access-Control-Allow-Origin: *` as Pages sent;
  403/404 serve `/404.html`; no CloudWatch alarm (the 5xx alarm was retired 2026-11-03); access logs to the CloudWatch log group `/escape/web-access`,
  kept 24 months (731 days), with no client IP or query string (the other sites' shape). The alias and
  certificate attach only once the certificate is ISSUED (rerun `npm run infra -- site`). The
  distribution uses the shared `edge` web ACL (projects-sysadmin `edge-waf` stack; rules count only
  until tuned).
- `escape-delivery`: the role GitHub Actions assumes (`vars.AWS_DEPLOY_ROLE_ARN`), `main` only. It can
  publish into the bucket, update the redirect store and clear the cache; it cannot change the stacks.

`deploy.yml` publishes the tested build on a push to `main`. A pull request runs its two test jobs
(`python-quality`, `build`) and stops: the deploy job, the only one that asks for an AWS identity, runs
only for a push to `main`, and a pull request's run sits in a concurrency group of its own. Data changes arrive that way too:
`scripts/publish.sh` (the Dagu job `publish-escaping-things`, started by hand) syncs from Grist and pushes.

**Legacy room routes are real 301s.** The build writes `_redirects.json` (`src/redirects-map.njk`, from
the same `legacyRooms` data as `room-legacy.njk`): every `/room/<Room-ID>-<name>/` route and room route
alias, path to room, plus the retired `/featured/` hub to `/` (`featured-moved.njk`). Each deploy copies it into the distribution's CloudFront key value store, and the
viewer-request function (`infra/viewer-request.mjs`) answers those paths with a 301 that keeps the query
string. The same function sends a bare path to its slash form and serves `index.html` for directory
URLs; the extensionless files it passes through are listed in its `FILES` (none today). The
meta-refresh pages are still built (the test reads the map from them) but never reached. `tests/e2e/built-site.cjs` (`npm run test:e2e`, after
`npm run build`; `deploy.yml` runs it) keeps the map equal to the redirect pages and `FILES` equal to
the build.

**Content types and caching** are set per file by `scripts/publish-plan.mjs`. `/feed.xml` (Atom) and
`/sitemap.xml` go out as `application/xml` (CloudFront does not compress `application/atom+xml`), the
JSON files as `application/json`, `.jpeg` and Airtable's uppercase `.JPG` as `image/jpeg`, Pagefind's
index files as bytes. The same e2e test fails when the build writes a file the table does not type, so
a new kind of file needs an entry there. Pages are five minutes in browsers and a day in CloudFront
(every deploy clears it). Only Eleventy Image's `/img/` copies, named by content hash, keep a week in
browsers: a room photo in `/images/rooms/` is named by its Airtable record and keeps that name when it is
replaced.

The build publishes all of `src/images`, so the Grist sync removes a team photo no room claims (the
room was deleted, or its photo taken off). More than three at once stops the sync with nothing
removed, because that is what a short answer from Grist looks like; `npm run sync -- --prune-photos`
confirms a real clear-out.

`npm run deploy:aws` (`scripts/deploy-aws.mjs`) refuses unless the site stack's live template equals
`infra/generated/site.json`, so infrastructure goes out first, on its own. It uploads the files whose
MD5 changed (`--all` re-uploads everything, needed after a `publish-plan.mjs` change), syncs the
redirect store, deletes what the build no longer writes, clears the cache, and reads the result back
through the CloudFront domain (the front page as built, `/feed.xml`'s type, a legacy room redirect, the
slash form, a 404). Tinylytics refuses the `cloudfront.net` host, so analytics only count on the real
domain. The deploy assumes the delivery role through GitHub's OIDC token; no AWS keys are stored.
The redirect store is read and written only when `_redirects.json` differs from the record of the last finished sync (`scripts/redirect-record.mjs`, at `_deploy/redirects-synced` in the bucket, unreachable through the distribution); `npm run deploy:aws -- --sync-redirects` forces a full sync, which is what corrects a hand edit to the store.

## Keyboard Shortcuts

Global shortcuts are defined in `src/_includes/base.njk`. A `?` overlay lists all shortcuts for users.

- `/` or `⌘K` / `Ctrl+K` — open Pagefind search
- `?` — show keyboard shortcuts help
- `Esc` — close overlay
- `g h` — Home, `g r` — Rooms, `g m` — Map, `g l` — Lists, `g t` — Trips, `g s` — Stats, `g p` — Players

All single-key and `g`-prefix shortcuts are suppressed when an input/textarea/select is focused.

## Notes

- Grist is the source of the data (`docs/GRIST-MIGRATION.md`). Never commit snapshots written by `npm run sync:airtable`: that would undo every edit made in Grist. It is kept until Airtable is retired, only for going back.
- The Grist key opens more than this document. It stays in `.env` on Otto: never print it or add it to this repository's Actions secrets.
- `npm run sync` is the source-data refresh step; there is no separate export pipeline to regenerate a flat room file.
- A room's address comes from its date and name, so correcting either moves the page. `npm run sync` then adds the old addresses to `src/_data/roomRouteAliases.json`, which the redirect map is built from: commit it with the snapshots, as `scripts/publish.sh` does.
- An untouched number cell is 0 in Grist, not empty. The sync drops a 0 rating, list position or coordinate pair; a Time Left of 0 is real (`ZERO_IS_EMPTY` in `scripts/sync_grist.py`).
- Prefer working from the normalized catalog rather than rebuilding ad hoc Airtable link resolution in page-specific files.
- Keep the typed entity model intact: do not reintroduce generic tag plumbing.
- Trip pages include an ordered room-card section and a route map with numbered stops.
- Room detail pages use a shared photo-backed room-card design for related rooms; avoid reintroducing one-off room card variants.
- Add featured player/trip Airtable IDs to `publicSlugs.json` before publishing their routes; do not derive an already-public slug from mutable display names.
