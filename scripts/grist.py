"""A small client for the Escaping Things Grist document.

Requires env vars:
  GRIST_API_KEY  - a key that can read the document (and write it, for scrape_morty_awards.py --apply)
  GRIST_DOC_ID   - the document's id
  GRIST_SERVER   - optional, https://docs.getgrist.com unless set
"""

import json
import os
import sys
import urllib.error
import urllib.request

DEFAULT_SERVER = "https://docs.getgrist.com"
TIMEOUT_SECONDS = 60


class GristRequestError(RuntimeError):
    """A Grist HTTP error with a status code callers can act on."""

    def __init__(self, status_code, message):
        self.status_code = status_code
        super().__init__(f"{status_code} {message}")


class Grist:
    def __init__(self, api_key, doc_id, server=DEFAULT_SERVER):
        self.base = f"{server.rstrip('/')}/api/docs/{doc_id}"
        self.headers = {"Authorization": f"Bearer {api_key}"}

    def request(self, method, path, payload=None):
        raw = self.read(path, method, payload)
        return json.loads(raw.decode("utf-8")) if raw else {}

    def read(self, path, method="GET", payload=None):
        """The response's bytes: JSON for most calls, a file for a download."""
        headers = dict(self.headers)
        body = None
        if payload is not None:
            headers["Content-Type"] = "application/json"
            body = json.dumps(payload).encode("utf-8")
        req = urllib.request.Request(self.base + path, data=body, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=TIMEOUT_SECONDS) as resp:
                return resp.read()
        except urllib.error.HTTPError as exc:
            message = exc.read().decode("utf-8", errors="replace")
            raise GristRequestError(exc.code, message) from exc
        except urllib.error.URLError as exc:
            raise RuntimeError(str(exc)) from exc

    def records(self, table):
        return self.request("GET", f"/tables/{table}/records")["records"]

    def attachments(self):
        """Every attachment's metadata (fileName, fileSize, timeUploaded) by id."""
        return {row["id"]: row["fields"] for row in self.request("GET", "/attachments")["records"]}

    def attachment_url(self, attachment_id):
        return f"{self.base}/attachments/{attachment_id}/download"


def from_env():
    """The client the environment describes, or exit saying what is missing."""
    api_key = os.environ.get("GRIST_API_KEY")
    doc_id = os.environ.get("GRIST_DOC_ID")
    if not api_key or not doc_id:
        print("Error: GRIST_API_KEY and GRIST_DOC_ID env vars are required.", file=sys.stderr)
        sys.exit(1)
    return Grist(api_key, doc_id, os.environ.get("GRIST_SERVER") or DEFAULT_SERVER)


def record_id(table, row):
    """The id the site knows a row by: its Airtable id, or one made from its row for a newer row."""
    return row["fields"].get("Airtable_Id") or f"grist{table.replace('_', '')}{row['id']}"
