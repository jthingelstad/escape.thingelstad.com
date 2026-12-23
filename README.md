# Escaping Things

The Escaping Things escape room team site, published at **[escape.thingelstad.com](https://escape.thingelstad.com)**.

This is an Eleventy-powered static site built from a normalized dataset kept in Grist. The current site includes:

- public room totals and played/scheduled breakdowns computed from the current snapshots
- country, company, trip, list, theme, award, and player coverage derived from the catalog
- typed entities for companies, locations, themes, players, awards, trips, lists, and experiences
- standalone featured pages for selected players and trips
- standalone list pages plus room/list/player/trip cross-linking

## Stack

- [Eleventy (11ty)](https://www.11ty.dev/) v3
- [Eleventy Image](https://www.11ty.dev/docs/plugins/image/) for responsive WebP/source image sets
- Nunjucks templates
- Plain CSS and vanilla JavaScript
- Leaflet for maps
- Chart.js for stats
- Pagefind for site-wide search
- Tinylytics for analytics
- S3 and CloudFront via GitHub Actions (see `AGENTS.md`; GitHub Pages until 2026-10-26)

No framework, no client-side data fetching, no runtime backend.

## Data Model

The data is edited in Grist. Raw snapshots of it live in `src/_data/airtable/` (the name and the record shape are from Airtable, the source until December 2026) and are synced with:

```bash
npm run sync
```

The sync script pulls these Grist tables:

- `Companies`
- `Locations`
- `Themes`
- `Players`
- `Awards`
- `Trips`
- `Lists`
- `List_Items`
- `Rooms`
- `Experiences`

Those raw snapshots are normalized in [src/_data/catalog.js](src/_data/catalog.js) through [lib/catalog.js](lib/catalog.js). The catalog is the canonical site data layer and exposes:

- `rooms`
- `companies`
- `locations`
- `themes`
- `players`
- `awards`
- `trips`
- `lists`
- `experiences`
- `featured.players`
- `featured.trips`
- lookup indexes by Airtable ID, canonical slug, legacy room ID, and public room number

Each room carries resolved relations and derived fields such as:

- contiguous chronological public room number
- optional legacy Airtable `Room ID`
- canonical date-and-name room slug and permalink
- `officialUrl` resolved by `Room URL -> Location URL -> Company URL`
- typed `players`, `awards`, `trips`, `lists`, and `themes`
- nested `company` and `location`
- `ratingSummary` from `Experiences`

## Public Pages

- `/` home page
- `/rooms/` typed, URL-driven room browser
- `/map/` filterable map
- `/stats/` stats and charts
- `/search/?q=<query>` shareable full-text search
- `/trips/` featured trip index
- `/players/` team roster and featured player index
- `/room/<room-slug>/`
- `/player/<slug>/` for featured players
- `/trip/<slug>/` for featured trips
- `/lists/` all public lists
- `/list/<slug>/` for standalone lists

## Development

Install dependencies:

```bash
npm install
```

Run the local dev server:

```bash
npm start
```

Build the site:

```bash
npm run build
```

Refresh the snapshots:

```bash
npm run sync
```

Run tests:

```bash
npm test
```

## Tests

The test suite covers:

- catalog normalization and data contracts
- contiguous public numbering independent of optional legacy Airtable IDs
- canonical date-and-name room routes plus legacy URL redirects
- public, played, and scheduled room-count semantics
- fallback `officialUrl` behavior
- hidden-room exclusion
- list and list-item relationship handling
- browser-level filter smoke tests using `jsdom`

## Grist Sync

The data moved from Airtable to Grist in December 2026: see [docs/GRIST-MIGRATION.md](docs/GRIST-MIGRATION.md).

The sync script reads these environment variables:

- `GRIST_API_KEY`
- `GRIST_DOC_ID`

It also reads `.env` in the project root if present. The key opens more than this document, so it stays on Otto and never goes into this repository's Actions secrets.

Public rooms must have a game name, a valid date and status, and exactly one valid location. `npm run sync`, the catalog build, and `scripts/publish.sh` fail before publishing when those contracts are broken. Hidden records may remain incomplete while they are being prepared.

The public room number is derived from chronological catalog order (date, then optional `Order`) and is therefore contiguous across visible rooms. `Room ID` is optional legacy metadata: when present it must be a positive, unique integer, but it is not used for display numbers, counts, or canonical links. Gaps in it are expected and harmless.

When multiple public rooms share a date, each must have a unique positive `Order` value. That makes the public sequence deterministic without depending on record order.

Canonical room links use `/room/YYYY-MM-DD/room-name/`. Previously published `/room/Room-ID-room-name/` links are generated as redirect pages so old bookmarks continue to work.

When adding rooms:

1. Complete the required room fields and relationships in Grist; keep unfinished records hidden.
2. Start `publish-escaping-things` in Dagu, or run `scripts/publish.sh`. `scripts/publish.sh --check` does everything but publish.

### Morty awards

Refresh the local Morty award cache and preview missing award links with:

```bash
uv run --locked --no-dev python scripts/scrape_morty_awards.py --scrape
```

The preview is read-only. Review its proposed and unmapped awards, then apply the cached
results with `--apply`. This writes to Grist. Apply mode merges links against each live award record, so it will not
remove links added after the last local snapshot.

## Search

The site separates typed browsing from text search:

- **Typed filters** on `/rooms/` and `/map/` — structured dropdowns backed by the inlined normalized catalog; active filters are preserved in the URL.
- **Site-wide search** via [Pagefind](https://pagefind.app) — full-text search across detail pages, accessible from the nav search button, the shareable `/search/?q=` route, `/`, or `⌘K`/`Ctrl+K`. Pagefind requires a full `npm run build` to regenerate its index.

Catalog filters, sort order, and the selected map room are URL state. User changes create browser-history entries, so Back and Forward restore prior views. Room links include a validated `from` context so room detail navigation can return to the filtered catalog, map, trip, list, or player page.

Featured player and trip routes are pinned by record ID in `src/_data/publicSlugs.json`. Add a stable entry there before publishing a newly featured entity; later display-name edits will not change its existing public URL.

## Deployment

Pushes to `main` trigger `.github/workflows/deploy.yml`, which tests and builds the site and publishes it to S3 and CloudFront. `AGENTS.md` ("S3 and CloudFront") has the stacks, the 301 redirects and the per-file content types.

Data changes are published by hand. `scripts/publish.sh` works in a throwaway worktree of `main`: it syncs from Grist, tests and builds the site, commits any changed snapshots and images as `Update room data.`, pushes, waits for `deploy.yml` to publish, and checks the live room data. On Otto it is the Dagu job `publish-escaping-things`, which has no schedule. The job `back-up-escaping-things` saves the Grist document and its new photos every night (`scripts/backup_grist.py`).

## License

Code is licensed under `CC-BY-SA-4.0`. Site content and underlying data are personal to the Escaping Things team.
