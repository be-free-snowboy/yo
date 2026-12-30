#!/usr/bin/env python3
"""Downloads the squat and push-up clips of the public CC BY 4.0 dataset
"A Multi-View Raw Video Dataset of Seven Fitness Exercises with Good/Bad Form Labels"
(A. Mashetty, Mendeley Data, V3, https://doi.org/10.17632/kgbb3yn47p.3).

Videos stay on the runner. They are never committed or uploaded.

Usage: python fetch.py <outDir>
"""
import json
import pathlib
import re
import sys
import urllib.request
import zipfile

API = "https://data.mendeley.com/public-api/datasets/kgbb3yn47p/files?folder_id=root&version=3"
# The three archives hold the same videos, sorted in three ways.
ARCHIVE = "Dataset Subject-wise.zip"
WANTED = re.compile(r"squat|push[\s_-]*up", re.I)


def main():
    out = pathlib.Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    request = urllib.request.Request(
        API, headers={"User-Agent": "pose-feasibility/1.0", "Accept": "application/json"}
    )
    with urllib.request.urlopen(request, timeout=120) as response:
        files = {f["filename"]: f["content_details"] for f in json.load(response)}
    with urllib.request.urlopen(files["README.md"]["download_url"], timeout=120) as response:
        print(response.read().decode(errors="replace"))
    archive = out / "dataset.zip"
    urllib.request.urlretrieve(files[ARCHIVE]["download_url"], archive)
    with zipfile.ZipFile(archive) as z:
        names = [i for i in z.infolist() if not i.is_dir()]
        chosen = [i for i in names if WANTED.search(pathlib.PurePosixPath(i.filename).name)]
        print(f"{len(names)} files, {len(chosen)} chosen")
        for i in chosen:
            print("FILE", i.filename, i.file_size)
            # Flat names of our own: nothing in the archive decides where a file lands.
            name = re.sub(r"[^\w.-]+", "_", pathlib.PurePosixPath(i.filename).name)
            (out / name).write_bytes(z.read(i))
    archive.unlink()


if __name__ == "__main__":
    main()
