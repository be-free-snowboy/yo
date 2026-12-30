"""Reads single clips out of the public CC BY 4.0 dataset "A Multi-View Raw Video Dataset of
Seven Fitness Exercises with Good/Bad Form Labels" (A. Mashetty, Mendeley Data, V3,
https://doi.org/10.17632/kgbb3yn47p.3) without downloading the whole archive.

Videos stay on the runner. They are never committed, cached or uploaded.
"""
import io
import json
import pathlib
import re
import time
import urllib.request
import zipfile
from collections import Counter

API = "https://data.mendeley.com/public-api/datasets/kgbb3yn47p/files?folder_id=root&version=3"
ARCHIVE = "Dataset Subject-wise.zip"
AGENT = {"User-Agent": "camera-replacement/1.0"}


class RemoteFile(io.RawIOBase):
    """A seekable file over HTTP ranges, so each shard loads only its own clips."""

    def __init__(self, url, size):
        self.url, self.size, self.at = url, size, 0

    def seekable(self):
        return True

    def readable(self):
        return True

    def tell(self):
        return self.at

    def seek(self, offset, whence=0):
        self.at = offset + (0, self.at, self.size)[whence]
        return self.at

    def readinto(self, buffer):
        end = min(self.size, self.at + len(buffer)) - 1
        if end < self.at:
            return 0
        request = urllib.request.Request(
            self.url, headers={**AGENT, "Range": f"bytes={self.at}-{end}"}
        )
        for wait in (5, 20, 60, None):  # The server is sometimes busy: ask again, slowly.
            try:
                with urllib.request.urlopen(request, timeout=120) as response:
                    if response.status != 206:
                        raise OSError(f"status {response.status} instead of a range")
                    data = response.read()
                break
            except OSError:
                if wait is None:
                    raise
                time.sleep(wait)
        buffer[: len(data)] = data
        self.at += len(data)
        return len(data)


def dataset():
    with urllib.request.urlopen(
        urllib.request.Request(API, headers=AGENT), timeout=120
    ) as response:
        files = {f["filename"]: f["content_details"] for f in json.load(response)}
    f = files[ARCHIVE]
    return zipfile.ZipFile(io.BufferedReader(RemoteFile(f["download_url"], f["size"]), 1 << 22))


def clips(archive):
    """(person, exercise, quality, view, entry) of every clip whose label means something."""
    entries = [i for i in archive.infolist() if i.filename.lower().endswith((".mp4", ".mov"))]
    same = Counter(i.CRC for i in entries)
    found = []
    for i in entries:
        name = pathlib.PurePosixPath(i.filename).stem.lower()
        m = re.fullmatch(r"subject_(\d+)_(\w+?)_(good|bad)_(front|side|diagonal)", name)
        if m and same[i.CRC] == 1:
            found.append((int(m[1]), m[2].replace("_", ""), m[3], m[4], i))
    return sorted(found, key=lambda c: c[:4])
