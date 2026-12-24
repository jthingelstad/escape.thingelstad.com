#!/usr/bin/env python3
"""Sync the Grist document into the snapshots under src/_data/airtable/.

Writes the same files, in the same shape, as sync_airtable.py, so everything
downstream of the snapshots is unchanged. Only the fields the site reads are
written. docs/GRIST-MIGRATION.md has the move from Airtable.

Requires GRIST_API_KEY and GRIST_DOC_ID (scripts/grist.py), from the
environment or .env.

Usage:
  npm run sync
"""

import json
import os
import sys
from datetime import datetime, timezone

from scripts import sync_airtable
from scripts.grist import from_env, record_id
from scripts.sync_airtable import (
    TABLES,
    download_team_photo,
    load_dotenv,
    validate_room_records,
    write_snapshot,
)

GRIST_TABLES = {
    "companies": "Companies",
    "locations": "Locations",
    "themes": "Themes",
    "players": "Players",
    "awards": "Awards",
    "trips": "Trips",
    "lists": "Lists",
    "listItems": "List_Items",
    "rooms": "Rooms",
    "experiences": "Experiences",
}

# What a row needs before the site can show it. Rooms have their own checks
# (validate_room_records). An empty row is one stray click in Grist, and would
# otherwise reach the site as "Unknown Player".
REQUIRED = {
    "companies": ["Company"],
    "locations": ["Company", "City"],
    "themes": ["Name"],
    "players": ["Name"],
    "awards": ["Organization", "Year"],
    "trips": ["Name"],
    "lists": ["Name"],
    "listItems": ["List", "Room"],
    "experiences": ["Room", "Player"],
}


def timestamp(seconds):
    return datetime.fromtimestamp(seconds, timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")


def date(seconds):
    return datetime.fromtimestamp(seconds, timezone.utc).strftime("%Y-%m-%d")


def plain(*columns):
    """Fields whose Grist column is the Airtable field name with underscores."""
    return {column.replace("_", " "): (column, None) for column in columns}


def ref(column, target):
    return (column, ("ref", target))


CREATED = {"Created at": ("Created_At", timestamp)}
MODIFIED = {"Modified at": ("Modified_At", timestamp)}

# Airtable field name -> (Grist column, how to convert its value).
FIELDS = {
    "companies": {**plain("Company", "Company_URL"), **CREATED, **MODIFIED},
    "locations": {
        **plain("Location", "City", "Region", "Country", "Location_URL"),
        "Company": ref("Company", "companies"),
        "Coordinates": ("Latitude", "coordinates"),
        **CREATED,
        **MODIFIED,
    },
    "themes": plain("Name"),
    "players": plain("Name", "Featured", "Bio"),
    "awards": plain("Name", "Organization", "Award_Name", "Year", "Award_Link"),
    "trips": plain("Name", "Featured", "Notes"),
    "lists": {
        **plain("Name", "Notes"),
        "List ID": ("List_ID", None),
        "Player": ref("Player", "players"),
        "Trip": ref("Trip", "trips"),
    },
    "listItems": {
        **plain("Order", "Notes", "List_Item_ID"),
        "List": ref("List", "lists"),
        "Room": ref("Room", "rooms"),
        **CREATED,
    },
    "rooms": {
        **plain("Game", "Order", "Status", "Commentary", "Notes", "Room_URL", "Morty_ID"),
        **plain("Hide", "Room_ID", "Time_Left", "Emojify"),
        "When": ("When", date),
        "thingelstad.com URL": ("Blog_URL", None),
        "Location": ref("Location", "locations"),
        "Players": ref("Players", "players"),
        "Themes": ref("Themes", "themes"),
        "Awards": ref("Awards", "awards"),
        "Trips": ref("Trips", "trips"),
        "Team Photo": ("Team_Photo", "photo"),
        **CREATED,
        **MODIFIED,
    },
    "experiences": {
        **plain("Rating", "Gameplay", "Atmosphere", "Experience", "Best_Things"),
        **plain("Comments", "Emojify", "Reviewed"),
        "Room": ref("Room", "rooms"),
        "Player": ref("Player", "players"),
        **CREATED,
        **MODIFIED,
    },
}


# Ratings run from half a star up and list positions from 1, so a 0 there is an untouched cell and
# not an answer. Time Left is not here: 0 is a room finished right at the buzzer.
ZERO_IS_EMPTY = {("experiences", "Rating"), ("listItems", "Order")}


def row_ids(value):
    """A Ref's or RefList's row ids. Grist gives a list as ["L", 1, 2] and no reference as 0."""
    if isinstance(value, list):
        return value[1:]
    return [value] if value else []


def photo_filename(site_id, filename, existing):
    """The photo's name with the extension of the file already in the repo.

    The two may differ in case only (.JPG and .jpg), which a Mac's disk hides
    and the build on Linux does not.
    """
    stem, ext = os.path.splitext(filename)
    wanted = f"team_{site_id}{ext}".lower()
    match = next((name for name in existing if name.lower() == wanted), None)
    return stem + os.path.splitext(match)[1] if match else filename


def build_snapshots(tables, attachments, existing_photos=()):
    """Turn Grist rows into Airtable-shaped records. Raises ValueError naming every bad row."""
    ids = {
        name: {row["id"]: record_id(GRIST_TABLES[name], row) for row in rows}
        for name, rows in tables.items()
    }
    errors = []
    snapshots = {}
    for name, rows in tables.items():
        table = GRIST_TABLES[name]
        seen = {}
        records = []
        for row in rows:
            site_id = ids[name][row["id"]]
            where = f"{table} row {row['id']}"
            if site_id in seen:
                errors.append(
                    f"{where} has the same Airtable id as row {seen[site_id]}. "
                    "A duplicated row copies it: clear the id on the new one."
                )
            seen.setdefault(site_id, row["id"])
            missing = [column for column in REQUIRED.get(name, []) if not row["fields"][column]]
            if missing:
                errors.append(f"{where} has no {' or '.join(missing)}. Fill it in or delete it.")

            fields = {}
            for field, (column, convert) in FIELDS[name].items():
                if column in row.get("errors", {}):
                    errors.append(f"{where} has an error in {column}: {row['errors'][column]}")
                    continue
                value = row["fields"][column]
                if isinstance(convert, tuple):
                    value = [ids[convert[1]][ref_id] for ref_id in row_ids(value)]
                elif convert == "coordinates":
                    pair = (value, row["fields"]["Longitude"])
                    value = None if None in pair or pair == (0, 0) else f"{pair[0]}, {pair[1]}"
                elif convert == "photo":
                    value = [
                        {
                            "id": photo_id,
                            "filename": photo_filename(
                                site_id, attachments[photo_id]["fileName"], existing_photos
                            ),
                        }
                        for photo_id in row_ids(value)
                    ]
                elif convert and value is not None:
                    value = convert(value)
                # A number cell nobody has filled in is 0 in Grist.
                if value == 0 and (name, field) in ZERO_IS_EMPTY:
                    continue
                # Airtable leaves an empty field out of a record.
                if value is None or value is False or value == "" or value == []:
                    continue
                fields[field] = value
            records.append(
                {
                    "id": site_id,
                    "createdTime": timestamp(row["fields"]["Created_At"]),
                    "fields": fields,
                }
            )
        snapshots[name] = records

    if errors:
        raise ValueError("Grist validation failed:\n" + "\n".join(f"  - {e}" for e in errors))
    return snapshots


def previous_photo_ids():
    """The id of the photo each room had at the last sync, from the committed snapshot."""
    path = os.path.join(sync_airtable.DATA_DIR, "rooms.json")
    if not os.path.isfile(path):
        return {}
    with open(path, encoding="utf-8") as handle:
        records = json.load(handle)["records"]
    photos = {}
    for record in records:
        attachments = record.get("fields", {}).get("Team Photo")
        if attachments:
            photos[record["id"]] = attachments[0].get("id")
    return photos


def needs_refresh(photo_id, previous_id):
    """Whether a photo file already in the repo may be another picture than this one.

    A room with no photo at the last sync may still have an older file. A photo
    last synced from Airtable, whose ids are strings ("att..."), was carried to
    Grist as it was, so its file stays.
    """
    return not isinstance(previous_id, str) and previous_id != photo_id


def remove_other_extensions(room_id, filename):
    """Remove the room's photo files other than `filename`, and return their names.

    A photo replaced by one of another type (.jpg, then .png) is written under a
    new name, and the build publishes all of src/images, so the old file would
    stay public. Only this room's files go, and never one whose name differs
    from `filename` in case alone: on a Mac's disk that is the same file.
    """
    stem = f"team_{room_id}"
    removed = []
    for name in sorted(os.listdir(sync_airtable.IMAGES_DIR)):
        path = os.path.join(sync_airtable.IMAGES_DIR, name)
        if os.path.splitext(name)[0] != stem or name.lower() == filename.lower():
            continue
        if os.path.isfile(path):
            os.remove(path)
            print(f"  Removed the photo it replaces: {name}")
            removed.append(name)
    return removed


def sync_photos(grist, rooms, previous):
    """Download the photos the repo does not have, and the ones replaced since the last sync.

    A room's files of another type than its photo are removed once the photo is
    in place. The photo of a room that has been deleted, or has no photo any
    more, goes in remove_unclaimed_photos, after every download has worked.
    """
    failed = []
    for room in rooms:
        for photo in room["fields"].get("Team Photo", [])[:1]:
            attachment = {
                "filename": photo["filename"],
                "url": grist.attachment_url(photo["id"]),
                "headers": grist.headers,
            }
            refresh = needs_refresh(photo["id"], previous.get(room["id"]))
            filename = download_team_photo(attachment, room["id"], refresh=refresh)
            if not filename:
                failed.append(room["fields"]["Game"])
                continue
            remove_other_extensions(room["id"], filename)
    if failed:
        raise RuntimeError(f"Could not download the photo for: {', '.join(failed)}")


# More unclaimed photos than this in one sync is not a tidy-up, it is a Grist
# answer that came back short. The sync stops and removes nothing.
UNCLAIMED_PHOTO_LIMIT = 3


def remove_unclaimed_photos(rooms, limit=UNCLAIMED_PHOTO_LIMIT, confirmed=False):
    """Remove the team photos no room claims, and return their names.

    The build publishes all of src/images, so the photo of a deleted room, or
    one taken off its room, would stay public at its old address. A photo is
    claimed by a room that has a Team Photo. More than `limit` unclaimed photos
    stops the sync with nothing removed, unless `confirmed` (--prune-photos).
    """
    claimed = {f"team_{room['id']}".lower() for room in rooms if room["fields"].get("Team Photo")}
    unclaimed = [
        name
        for name in sorted(os.listdir(sync_airtable.IMAGES_DIR))
        if name.startswith("team_")
        and os.path.splitext(name)[0].lower() not in claimed
        and os.path.isfile(os.path.join(sync_airtable.IMAGES_DIR, name))
    ]
    if len(unclaimed) > limit and not confirmed:
        raise RuntimeError(
            f"{len(unclaimed)} photos belong to no room ({', '.join(unclaimed[:5])}...). "
            f"More than {limit} at once looks like a short answer from Grist, so none was removed. "
            "If the rooms really are gone, run the sync again with --prune-photos."
        )
    for name in unclaimed:
        os.remove(os.path.join(sync_airtable.IMAGES_DIR, name))
        print(f"  Removed a photo no room claims: {name}")
    return unclaimed


def main():
    load_dotenv()
    grist = from_env()

    try:
        tables = {}
        for name, table in GRIST_TABLES.items():
            tables[name] = grist.records(table)
            print(f"Fetched {table}: {len(tables[name])} records")
        existing = os.listdir(sync_airtable.IMAGES_DIR)
        snapshots = build_snapshots(tables, grist.attachments(), existing)
        validate_room_records(snapshots["rooms"], snapshots["locations"])

        print("Syncing local team photos...")
        sync_photos(grist, snapshots["rooms"], previous_photo_ids())
        remove_unclaimed_photos(snapshots["rooms"], confirmed="--prune-photos" in sys.argv[1:])
    except (RuntimeError, ValueError) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        sys.exit(1)

    print("Writing snapshots...")
    for name, table_name in TABLES.items():
        write_snapshot(name, table_name, snapshots[name])


if __name__ == "__main__":
    main()
