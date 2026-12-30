#!/usr/bin/env python3
"""Downloads the squat and push-up clips of the public CC BY 4.0 dataset
"A Multi-View Raw Video Dataset of Seven Fitness Exercises with Good/Bad Form Labels"
(A. Mashetty, Mendeley Data, V3, https://doi.org/10.17632/kgbb3yn47p.3).

Videos stay on the runner. They are never committed or uploaded.

Usage: python fetch.py <outDir> [--list]
"""
import json
import pathlib
import re
import sys
import urllib.request

DATASET, VERSION = "kgbb3yn47p", 3
API = f"https://data.mendeley.com/public-api/datasets/{DATASET}"
WANTED = re.compile(r"squat|push[\s_-]*up", re.I)


def get(url):
    request = urllib.request.Request(
        url, headers={"User-Agent": "pose-feasibility/1.0", "Accept": "application/json"}
    )
    with urllib.request.urlopen(request, timeout=120) as response:
        return json.load(response)


def main():
    out = pathlib.Path(sys.argv[1])
    folders = {f["id"]: f for f in get(f"{API}/folders/{VERSION}")}

    def path(folder_id):
        parts = []
        while folder_id in folders:
            parts.append(folders[folder_id]["name"])
            folder_id = folders[folder_id].get("parent_id")
        return "/".join(reversed(parts))

    listing = []
    for folder_id in ["root", *folders]:
        for f in get(f"{API}/files?folder_id={folder_id}&version={VERSION}"):
            d = f["content_details"]
            listing.append((path(folder_id), f["filename"], d["size"], d["download_url"]))
    total = sum(x[2] for x in listing)
    print(f"{len(folders)} folders, {len(listing)} files, {total / 1e9:.2f} GB")
    seen, chosen = set(), []
    for folder, name, size, url in sorted(listing):
        # The same videos are stored three times, once per way of sorting them.
        if WANTED.search(name) and (name, size) not in seen:
            seen.add((name, size))
            chosen.append((folder, name, size, url))
    print(f"chosen: {len(chosen)} files, {sum(x[2] for x in chosen) / 1e9:.2f} GB")
    for x in (listing if len(chosen) == 0 else chosen)[:400]:
        print("FILE", x[0], "|", x[1], "|", x[2])
    if "--list" in sys.argv:
        return
    out.mkdir(parents=True, exist_ok=True)
    for _, name, size, url in chosen:
        target = out / name.replace("/", "_")
        urllib.request.urlretrieve(url, target)
        if target.stat().st_size != size:
            raise SystemExit(f"{name}: {target.stat().st_size} bytes, expected {size}")


if __name__ == "__main__":
    main()
