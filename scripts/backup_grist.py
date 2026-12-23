#!/usr/bin/env python3
"""Save the Grist document, and the photos added to it, in a folder on this computer.

Reads Grist and changes nothing there. The otto-ops job back-up-escaping-things runs it every
night, just before the critical-state backup copies the folder to S3 (projects-sysadmin,
docs/RESTORE.md says how to put it back).

  escaping-things.grist   the whole document: tables, pages, formulas, access rules, history
  photos/<id>-<size>.jpg  one file for each photo added since the Airtable archive was made

A document download leaves the photos out. The first 106 are in that archive with their
originals, so only later ones are saved here. <id> is the number in a room's Team_Photo column.

Requires GRIST_API_KEY and GRIST_DOC_ID (scripts/grist.py), from the environment or .env.

Usage:
  uv run --locked --no-dev python -m scripts.backup_grist FOLDER
"""

import argparse
import os
import sqlite3
import sys
from pathlib import Path

from scripts.grist import from_env
from scripts.sync_airtable import load_dotenv

# When the last of the 106 archived photos was put in Grist.
ARCHIVED_UNTIL = "2026-12-23T15:18:32.856Z"
DOCUMENT = "escaping-things.grist"


def write_private(path, content, check=None):
    """Write a file only this user can read, replacing the old one once the new one is good."""
    partial = path.with_name(path.name + ".partial")
    partial.unlink(missing_ok=True)
    try:
        with open(os.open(partial, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "wb") as handle:
            handle.write(content)
        if check:
            check(partial)
        partial.replace(path)
    finally:
        partial.unlink(missing_ok=True)


def check_document(path):
    """Raise unless the file is a sound Grist document that still has rooms."""
    try:
        connection = sqlite3.connect(f"{path.resolve().as_uri()}?mode=ro", uri=True)
        try:
            result = connection.execute("PRAGMA quick_check").fetchone()[0]
            rooms = connection.execute("SELECT count(*) FROM Rooms").fetchone()[0]
        finally:
            connection.close()
    except sqlite3.Error as exc:
        raise RuntimeError(f"The downloaded document cannot be read: {exc}") from exc
    if result != "ok" or not rooms:
        raise RuntimeError(f"The downloaded document is not sound: {result}, {rooms} rooms")


def photo_name(photo_id, photo):
    return f"{photo_id}-{photo['fileSize']}{Path(photo['fileName']).suffix.lower()}"


def back_up(grist, folder):
    """Save the document and any new photos. Returns how many photos were downloaded."""
    photos = folder / "photos"
    for directory in (folder, photos):
        directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    write_private(folder / DOCUMENT, grist.read("/download"), check_document)

    saved = 0
    for photo_id, photo in grist.attachments().items():
        path = photos / photo_name(photo_id, photo)
        if photo["timeUploaded"] <= ARCHIVED_UNTIL or path.exists():
            continue
        content = grist.read(f"/attachments/{photo_id}/download")
        if len(content) != photo["fileSize"]:
            raise RuntimeError(
                f"Photo {photo_id} is {len(content)} bytes, not the {photo['fileSize']} Grist lists"
            )
        write_private(path, content)
        saved += 1
    return saved


def main():
    parser = argparse.ArgumentParser(description="Save the Grist document and its new photos.")
    parser.add_argument("folder", type=Path)
    folder = parser.parse_args().folder.expanduser()
    load_dotenv()
    grist = from_env()
    try:
        saved = back_up(grist, folder)
    except (RuntimeError, OSError) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        sys.exit(1)
    size = (folder / DOCUMENT).stat().st_size // 1024
    kept = sum(1 for path in (folder / "photos").iterdir() if path.is_file())
    print(f"Saved the document ({size} KB). New photos: {saved}; photos kept here: {kept}.")


if __name__ == "__main__":
    main()
