import sqlite3
import tempfile
import unittest
from pathlib import Path

from scripts.backup_grist import DOCUMENT, back_up

NEW = "2026-12-24T00:00:00.000Z"


def document(rooms=1):
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "made.grist"
        connection = sqlite3.connect(path)
        connection.execute("CREATE TABLE Rooms (id INTEGER)")
        connection.executemany("INSERT INTO Rooms VALUES (?)", [(n,) for n in range(rooms)])
        connection.commit()
        connection.close()
        return path.read_bytes()


class FakeGrist:
    def __init__(self, content, photos=None):
        self.content = content
        self.photos = photos or {}
        self.reads = []

    def attachments(self):
        return self.photos

    def read(self, path):
        self.reads.append(path)
        return self.content if path == "/download" else b"photo"


def photo(when=NEW, size=5):
    return {"fileName": "Team.JPG", "fileSize": size, "timeUploaded": when}


class BackUpTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.folder = Path(temporary.name) / "backup"

    def test_saves_the_document_and_only_photos_the_archive_lacks(self):
        grist = FakeGrist(document(), {1: photo("2026-12-23T15:18:32.856Z"), 107: photo()})

        self.assertEqual(back_up(grist, self.folder), 1)

        self.assertEqual((self.folder / DOCUMENT).read_bytes(), grist.content)
        self.assertEqual([p.name for p in (self.folder / "photos").iterdir()], ["107-5.jpg"])
        self.assertEqual((self.folder / DOCUMENT).stat().st_mode & 0o777, 0o600)
        self.assertEqual(self.folder.stat().st_mode & 0o777, 0o700)

    def test_a_photo_already_saved_is_not_downloaded_again(self):
        grist = FakeGrist(document(), {107: photo()})
        back_up(grist, self.folder)
        grist.reads.clear()

        self.assertEqual(back_up(grist, self.folder), 0)
        self.assertEqual(grist.reads, ["/download"])

    def test_a_bad_document_leaves_the_last_good_one(self):
        good = document()
        back_up(FakeGrist(good), self.folder)

        for bad in (b"<html>Sign in</html>", document(rooms=0)):
            with self.assertRaises(RuntimeError):
                back_up(FakeGrist(bad), self.folder)
            self.assertEqual((self.folder / DOCUMENT).read_bytes(), good)
            self.assertEqual(list(self.folder.glob("*.partial")), [])

    def test_a_cut_off_photo_is_not_kept(self):
        with self.assertRaises(RuntimeError):
            back_up(FakeGrist(document(), {107: photo(size=9)}), self.folder)
        self.assertEqual(list((self.folder / "photos").iterdir()), [])


if __name__ == "__main__":
    unittest.main()
