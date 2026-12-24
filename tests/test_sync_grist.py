import re
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from PIL import Image

from scripts.sync_airtable import download_team_photo
from scripts.sync_grist import (
    FIELDS,
    GRIST_TABLES,
    build_snapshots,
    photo_filename,
    remove_other_extensions,
    remove_unclaimed_photos,
    sync_photos,
)

CREATED = 1700000000


def row(table, number, airtable_id=None, errors=None, **values):
    """A Grist row with every column the sync reads, empty unless given."""
    fields = {column: None for column, _ in FIELDS[table].values()}
    fields.update(Airtable_Id=airtable_id or "", Created_At=CREATED, **values)
    if "Modified_At" in fields:
        fields["Modified_At"] = CREATED
    return {"id": number, "fields": fields, **({"errors": errors} if errors else {})}


def document(**changes):
    tables = {name: [] for name in GRIST_TABLES}
    tables["companies"] = [row("companies", 1, "recCompany", Company="Lockhouse")]
    tables["locations"] = [
        row(
            "locations",
            1,
            "recLocation",
            Location="Lockhouse (Paul)",
            Company=1,
            City="Paul",
            Latitude=44.9,
            Longitude=-93.1,
        )
    ]
    tables["players"] = [
        row("players", 1, "recPlayer", Name="Pat", Featured=False),
        row("players", 2, Name="Sam", Featured=True),
    ]
    tables["rooms"] = [
        row(
            "rooms",
            3,
            "recRoom",
            Game="The Vault",
            When=1766361600,
            Location=1,
            Players=["L", 2, 1],
            Team_Photo=["L", 7],
            Status="Escaped",
            Time_Left=0,
            Hide=False,
            Notes="",
        ),
        row("rooms", 9, Game="New Room", When=1766361600, Location=1, Status="Scheduled"),
    ]
    tables.update(changes)
    return tables


ATTACHMENTS = {7: {"fileName": "vault.jpg"}}


class BuildSnapshotsTests(unittest.TestCase):
    def test_writes_airtable_shaped_records(self):
        rooms = build_snapshots(document(), ATTACHMENTS)["rooms"]

        self.assertEqual(
            rooms[0],
            {
                "id": "recRoom",
                "createdTime": "2023-11-14T22:13:20.000Z",
                "fields": {
                    "Game": "The Vault",
                    "Status": "Escaped",
                    "Time Left": 0,
                    "When": "2025-12-22",
                    "Location": ["recLocation"],
                    "Players": ["gristPlayers2", "recPlayer"],
                    "Team Photo": [{"id": 7, "filename": "vault.jpg"}],
                    "Created at": "2023-11-14T22:13:20.000Z",
                    "Modified at": "2023-11-14T22:13:20.000Z",
                },
            },
        )

    def test_a_row_added_in_grist_gets_a_lasting_id_of_its_own(self):
        rooms = build_snapshots(document(), ATTACHMENTS)["rooms"]

        self.assertEqual(rooms[1]["id"], "gristRooms9")

    def test_refuses_a_duplicated_row(self):
        copied = [row("players", n, "recPlayer", Name="Pat") for n in (1, 2)]

        with self.assertRaisesRegex(ValueError, "Players row 2 has the same Airtable id as row 1"):
            build_snapshots(document(players=copied), ATTACHMENTS)

    def test_refuses_an_empty_row(self):
        players = [*document()["players"], row("players", 5)]

        with self.assertRaisesRegex(ValueError, "Players row 5 has no Name"):
            build_snapshots(document(players=players), ATTACHMENTS)

    def test_refuses_a_formula_error(self):
        rooms = document()["rooms"]
        rooms[0]["errors"] = {"Time_Left": "ValueError"}

        with self.assertRaisesRegex(ValueError, "Rooms row 3 has an error in Time_Left"):
            build_snapshots(document(rooms=rooms), ATTACHMENTS)

    def test_joins_the_coordinates_only_when_both_are_there(self):
        half = row("locations", 2, "recHalf", Company=1, City="Paul", Latitude=44.9, Longitude=None)
        locations = [*document()["locations"], half]

        records = build_snapshots(document(locations=locations), ATTACHMENTS)["locations"]

        self.assertEqual(records[0]["fields"]["Coordinates"], "44.9, -93.1")
        self.assertNotIn("Coordinates", records[1]["fields"])

    def test_a_number_cell_nobody_filled_in_is_empty(self):
        changes = {
            "locations": [
                *document()["locations"],
                row("locations", 2, Company=1, City="Paul", Latitude=0, Longitude=0),
            ],
            "experiences": [row("experiences", 1, Room=3, Player=1, Rating=0)],
            "lists": [row("lists", 1, Name="Favorites")],
            "listItems": [row("listItems", 1, List=1, Room=3, Order=0)],
        }

        records = build_snapshots(document(**changes), ATTACHMENTS)

        self.assertNotIn("Coordinates", records["locations"][1]["fields"])
        self.assertNotIn("Rating", records["experiences"][0]["fields"])
        self.assertNotIn("Order", records["listItems"][0]["fields"])
        self.assertEqual(records["rooms"][0]["fields"]["Time Left"], 0)

    def test_supplies_every_field_the_site_reads(self):
        catalog = (Path(__file__).parent.parent / "lib" / "catalog.js").read_text(encoding="utf-8")
        read = set(re.findall(r"fields\.get\('([^']+)'\)", catalog))
        read |= set(re.findall(r"fields\?\.\['([^']+)'\]", catalog))
        read |= set(re.findall(r"fields\?\.([A-Z]\w*)", catalog))
        supplied = {field for fields in FIELDS.values() for field in fields}

        self.assertGreater(len(read), 30)
        # "Public Slug" is an optional override that Airtable never had either.
        self.assertEqual(read - supplied - {"Public Slug"}, set())


class PhotoTests(unittest.TestCase):
    def setUp(self):
        # No test here reads or changes the repo's own photos.
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.images = Path(directory.name)
        images = patch("scripts.sync_airtable.IMAGES_DIR", directory.name)
        images.start()
        self.addCleanup(images.stop)

    def test_a_photo_no_room_claims_is_removed(self):
        rooms = [
            {"id": "recKept", "fields": {"Team Photo": [{"id": 1}]}},
            {"id": "recNoPhoto", "fields": {}},
        ]
        for name in (
            "team_recKept.JPG",
            "team_recNoPhoto.jpg",
            "team_recDeleted.png",
            "placeholder.svg",
        ):
            (self.images / name).write_bytes(b"x")

        removed = remove_unclaimed_photos(rooms)

        self.assertEqual(removed, ["team_recDeleted.png", "team_recNoPhoto.jpg"])
        self.assertEqual(
            sorted(path.name for path in self.images.iterdir()),
            ["placeholder.svg", "team_recKept.JPG"],
        )

    def test_a_short_answer_from_grist_removes_no_photo(self):
        names = [f"team_rec{number}.jpg" for number in range(5)]
        for name in names:
            (self.images / name).write_bytes(b"x")

        with self.assertRaisesRegex(RuntimeError, "5 photos belong to no room"):
            remove_unclaimed_photos([])
        self.assertEqual(sorted(path.name for path in self.images.iterdir()), names)

        self.assertEqual(remove_unclaimed_photos([], confirmed=True), names)
        self.assertEqual(list(self.images.iterdir()), [])

    def test_keeps_the_case_of_the_file_in_the_repo(self):
        existing = ["team_recRoom.JPG"]

        self.assertEqual(photo_filename("recRoom", "vault.jpg", existing), "vault.JPG")
        self.assertEqual(photo_filename("recOther", "vault.jpg", existing), "vault.jpg")

    @patch("scripts.sync_grist.download_team_photo", return_value="team.jpg")
    def test_refreshes_a_photo_unless_the_file_is_known_to_be_the_same(self, download):
        grist = unittest.mock.Mock(headers={"Authorization": "Bearer x"})
        rooms = build_snapshots(document(), ATTACHMENTS)["rooms"]

        cases = (
            ({}, True),
            ({"recRoom": 6}, True),
            ({"recRoom": 7}, False),
            ({"recRoom": "att1"}, False),
        )
        for previous, refresh in cases:
            download.reset_mock()
            sync_photos(grist, rooms, previous)
            self.assertEqual(download.call_count, 1)
            self.assertEqual(download.call_args.kwargs, {"refresh": refresh})

    @patch("scripts.sync_grist.download_team_photo", return_value=None)
    def test_a_photo_that_cannot_be_downloaded_stops_the_sync(self, _):
        grist = unittest.mock.Mock(headers={})
        rooms = build_snapshots(document(), ATTACHMENTS)["rooms"]

        with self.assertRaisesRegex(RuntimeError, "The Vault"):
            sync_photos(grist, rooms, {})

    def test_refresh_replaces_a_photo_of_the_same_shape(self):
        with tempfile.TemporaryDirectory() as directory:
            new = Path(directory) / "new.jpg"
            current = Path(directory) / "team_recRoom.jpg"
            Image.new("RGB", (40, 30), "blue").save(new)
            Image.new("RGB", (40, 30), "red").save(current)
            attachment = {"filename": "vault.jpg", "url": new.as_uri()}

            with patch("scripts.sync_airtable.IMAGES_DIR", directory):
                download_team_photo(attachment, "recRoom")
                self.assertNotEqual(current.read_bytes(), new.read_bytes())
                download_team_photo(attachment, "recRoom", refresh=True)

            self.assertEqual(current.read_bytes(), new.read_bytes())

    def test_a_photo_of_another_type_does_not_leave_the_old_file(self):
        source = self.images / "source.png"
        Image.new("RGB", (40, 30), "blue").save(source)
        old = self.images / "team_recRoom.jpg"
        Image.new("RGB", (40, 30), "red").save(old)
        others = [self.images / "team_recRoomTwo.jpg", self.images / "team_recOther.jpg"]
        for other in others:
            other.write_bytes(b"another room")
        grist = unittest.mock.Mock(headers={})
        grist.attachment_url.return_value = source.as_uri()
        attachments = {7: {"fileName": "vault.png"}}
        rooms = build_snapshots(document(), attachments)["rooms"]

        sync_photos(grist, rooms, {"recRoom": 6})

        self.assertTrue((self.images / "team_recRoom.png").is_file())
        self.assertFalse(old.exists())
        for other in others:
            self.assertTrue(other.is_file(), other.name)

    def test_the_old_file_stays_when_the_new_photo_cannot_be_had(self):
        old = self.images / "team_recRoom.jpg"
        Image.new("RGB", (40, 30), "red").save(old)
        grist = unittest.mock.Mock(headers={})
        grist.attachment_url.return_value = (self.images / "missing.png").as_uri()
        rooms = build_snapshots(document(), {7: {"fileName": "vault.png"}})["rooms"]

        with self.assertRaisesRegex(RuntimeError, "The Vault"):
            sync_photos(grist, rooms, {"recRoom": 6})

        self.assertTrue(old.is_file())

    def test_removing_other_types_keeps_the_photo_and_its_case(self):
        kept = self.images / "team_recRoom.JPG"
        kept.write_bytes(b"photo")
        (self.images / "team_recRoom.png").write_bytes(b"old")
        (self.images / "team_recRoom.jpeg").write_bytes(b"older")

        removed = remove_other_extensions("recRoom", "team_recRoom.jpg")

        self.assertEqual(removed, ["team_recRoom.jpeg", "team_recRoom.png"])
        self.assertEqual([path.name for path in self.images.iterdir()], ["team_recRoom.JPG"])


if __name__ == "__main__":
    unittest.main()
