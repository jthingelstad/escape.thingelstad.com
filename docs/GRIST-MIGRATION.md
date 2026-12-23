# Moving from Airtable to Grist

Started 2026-12-23. **Grist is the source**: edit records there, never in Airtable. Airtable stays as
it was, untouched, until it is retired.

## Why

Jamie already uses Grist elsewhere and does not like Airtable's phone app or its pushes toward a
subscription. The Airtable review form is not used, so nothing is lost there. A way for family
members to submit reviews is a separate project, to be built later.

## Where it stands

| Step | State |
| --- | --- |
| 1. Archive the Airtable base and its original photos | Done 2026-12-23 |
| 2. Build the Grist document and load it | Done: 435 records and 106 photos, compared with Airtable value by value and byte by byte |
| 3. Pages for editing (rooms, reviews, lists, places, missing details) | Done |
| 4. A sync from Grist, and the Morty lookup able to write there | Done: `npm run sync`, `scrape_morty_awards.py --apply` |
| 5. Build the site from both and compare | Done: all 1,499 files identical |
| 6. Cut over | Done 2026-12-23 |
| 7. Retire Airtable | A month after the cutover |

## How the sync works

`scripts/sync_grist.py` writes the same files as `scripts/sync_airtable.py`, in the same shape and
under the same folder, so nothing downstream changes. Every record keeps its Airtable id, which
Grist holds in an `Airtable_Id` column. A row added in Grist gets an id made from its row number,
such as `gristRooms116`.

It writes only the fields the site reads. A test compares its field list with `lib/catalog.js`, so a
field the catalog starts reading fails the tests until the sync supplies it. It stops, naming the
row, on an empty row, a duplicated row that kept its Airtable id, a formula error, or a photo that
will not download.

It needs `GRIST_API_KEY` and `GRIST_DOC_ID`, which `.env.tpl` fills in on Otto. The key is Jamie's
own (Jamie, 2026-12-23: "I would like to just use the existing key"). It opens other Grist documents
too, so it stays on Otto: never add it to this repository's Actions secrets.

## The cutover

- `scripts/publish.sh` replaced the Sync Airtable & Deploy workflow and `scripts/update.sh`. The Dagu
  job `publish-escaping-things` runs it on Otto, because the key may not go to GitHub.
- The Dagu job `back-up-escaping-things` saves the document and its new photos every night, and the
  critical-state backup copies them to S3. The first 106 photos are in the Airtable archive.
- `npm run sync` and the Morty lookup use Grist.
- Nothing had to be carried over: on 2026-12-23 no record differed between the two.

To go back, revert that change and run `npm run sync:airtable`. Records edited in Grist since would
have to be copied over by hand.

## Retiring Airtable

A month after the cutover, remove the Airtable token from the repository's secrets and from
`.env.tpl`, and delete the Airtable scripts. `sync_grist.py` uses the validation, photo and snapshot
code in `sync_airtable.py`, so that code moves first. The archive stays.

## After that: slugs instead of Airtable ids

A second release, so that a problem in one is not mistaken for the other. Airtable ids are public
today in photo file names, feed entry ids, kudos keys and old `#rec...` links, but not in room,
player or trip addresses.

- Every table in Grist has a `Slug`, filled when a row is added and kept when its name changes. An
  `Old_Addresses` column feeds redirects and replaces `publicSlugs.json` and
  `roomRouteAliases.json`.
- One fixed file maps the 115 rooms to their Airtable ids, so feed readers do not show old rooms as
  new, kudos are kept, and `#rec...` links still work.
- Photos are renamed by slug, with a one-time redirect from the old names. `infra/viewer-request.mjs`
  passes paths with a dot straight through today, so it needs a small change.
