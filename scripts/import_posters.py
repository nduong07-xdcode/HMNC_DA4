"""Add TMDB poster paths to the frontend manifest using MovieLens links.csv."""

import argparse
import csv
import json
import os
import re
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = ROOT / "frontend/public/posters.json"
POSTER_PATH = re.compile(r"/[A-Za-z0-9_-]+\.(jpe?g|png|webp)")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--links", type=Path, default=ROOT / "data/ml-latest-small/links.csv")
    parser.add_argument("--limit", type=int, default=100, help="Maximum lookups for this run")
    args = parser.parse_args()
    token = os.getenv("TMDB_READ_TOKEN")
    if not token:
        parser.error("Set TMDB_READ_TOKEN to your TMDB API Read Access Token.")
    if args.limit < 1:
        parser.error("--limit must be positive.")

    posters = json.loads(MANIFEST.read_text(encoding="utf-8"))
    with args.links.open(encoding="utf-8-sig", newline="") as stream:
        pending = [
            (row["movieId"], row["tmdbId"])
            for row in csv.DictReader(stream)
            if row["movieId"].isdigit() and row["tmdbId"].isdigit() and row["movieId"] not in posters
        ][:args.limit]

    updated = 0
    try:
        with httpx.Client(headers={"Authorization": f"Bearer {token}"}, timeout=15) as client:
            for movie_id, tmdb_id in pending:
                response = client.get(f"https://api.themoviedb.org/3/movie/{tmdb_id}")
                path = None
                if response.status_code != 404:
                    response.raise_for_status()
                    path = response.json().get("poster_path")
                    if path is not None and not POSTER_PATH.fullmatch(path):
                        raise ValueError(f"Invalid poster path for TMDB ID {tmdb_id}")
                posters[movie_id] = path
                updated += 1
    finally:
        if updated:
            ordered = dict(sorted(posters.items(), key=lambda item: int(item[0])))
            temporary = MANIFEST.with_suffix(".json.tmp")
            temporary.write_text(json.dumps(ordered, indent=2) + "\n", encoding="utf-8")
            temporary.replace(MANIFEST)
        print(f"Updated {updated} entries in {MANIFEST.name}.")


if __name__ == "__main__":
    main()
