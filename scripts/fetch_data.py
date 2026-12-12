"""Download or import the pinned MovieLens archive. Only extract expected files."""
import argparse
import hashlib
import io
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
URL = "https://files.grouplens.org/datasets/movielens/ml-latest-small.zip"
SHA256 = "696d65a3dfceac7c45750ad32df2c259311949efec81f0f144fdfb91ebc9e436"


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--zip", type=Path, help="Use an existing official archive")
    args = parser.parse_args()
    if args.zip:
        raw = args.zip.read_bytes()
    else:
        with urllib.request.urlopen(URL, timeout=120) as response:
            raw = response.read()
    if hashlib.sha256(raw).hexdigest() != SHA256:
        raise SystemExit("Unexpected MovieLens checksum. Expected the September 2018 snapshot.")
    target = ROOT / "data" / "ml-latest-small"
    target.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        for name in ("movies.csv", "ratings.csv", "tags.csv", "links.csv", "README.txt"):
            (target / name).write_bytes(archive.read(f"ml-latest-small/{name}"))
    print(target)
