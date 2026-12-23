# Moving from Airtable to Grist

Started 2026-12-23. **The live site still builds from Airtable**, and Airtable is where records are
edited until the cutover below.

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
| 4. A sync from Grist, and the Morty lookup able to write there | Done: `npm run sync:grist`, `scrape_morty_awards.py --apply --to grist` |
| 5. Build the site from both and compare | Done: all 1,499 files identical |
| 6. Cut over | Waiting for Jamie |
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

## Cutover

1. Replace the Sync Airtable & Deploy workflow, which runs on GitHub, with a job on Otto that Jamie
   can start from Dagu. It does what `scripts/update.sh` does: sync, test, build, commit and push.
2. Have a regular backup of the document in place. A document download leaves the photos out, so the
   backup needs the attachments archive too.
3. Stop editing Airtable.
4. Load what changed in Airtable since 2026-12-23. Compare first: a record edited in both places is
   settled by hand, never overwritten.
5. Run both syncs, build from each, and compare again.
6. Point `npm run sync`, `scripts/update.sh` and the Morty script's default at Grist, and delete the
   Sync Airtable & Deploy workflow. Update `README.md`, `AGENTS.md` and the cross-site flow map.
7. Publish, and check the live site.

To go back, revert that change and run the Airtable sync. Records edited in Grist since would have
to be copied over by hand.

A month later, remove the Airtable token from the repository's secrets and from `.env.tpl`, and delete
the Airtable scripts. The archive stays.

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
