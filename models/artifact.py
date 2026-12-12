"""Offline writer for the v1 read-only recommendation index."""
import argparse
import csv
import hashlib
import json
import os
import sqlite3
import tempfile
import time
from contextlib import closing
from datetime import UTC, datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def arguments(module_file):
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", type=Path, default=ROOT / "data/ml-latest-small")
    parser.add_argument("--output", type=Path, default=Path(module_file).with_name("model.sqlite3"))
    return parser.parse_args()


def read_csv(path):
    with path.open(encoding="utf-8", newline="") as handle:
        return list(csv.DictReader(handle))


def publish(path, model, release, inputs, params, movie_ids, neighbors):
    """Stage a whole index and replace the previous release only after commit."""
    digest = hashlib.sha256(json.dumps(params, sort_keys=True).encode())
    for source in inputs:
        digest.update(hashlib.sha256(source.read_bytes()).digest())
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, suffix=".building", delete=False) as tmp:
        staged = Path(tmp.name)
    try:
        with closing(sqlite3.connect(staged)) as db, db:
            db.executescript("""
                PRAGMA foreign_keys = ON;
                CREATE TABLE movies (id INTEGER PRIMARY KEY);
                CREATE TABLE neighbors (
                    source INTEGER REFERENCES movies(id), rank INTEGER CHECK(rank BETWEEN 1 AND 20),
                    target INTEGER REFERENCES movies(id), score REAL CHECK(score > 0 AND score <= 1),
                    common_raters INTEGER, PRIMARY KEY(source, rank),
                    CHECK(source <> target), UNIQUE(source, target)
                ) WITHOUT ROWID;
                CREATE TABLE manifest (metadata TEXT NOT NULL);
            """)
            db.executemany("INSERT INTO movies VALUES (?)", ((int(i),) for i in movie_ids))
            db.executemany("INSERT INTO neighbors VALUES (?,?,?,?,?)", neighbors)
            edges, covered = db.execute("SELECT count(*), count(DISTINCT source) FROM neighbors").fetchone()
            metadata = dict(model=model, version=f"{release}+{digest.hexdigest()[:12]}",
                            built_at=datetime.now(UTC).isoformat(), parameters=params,
                            movies=len(movie_ids), covered_movies=covered, neighbors=edges)
            db.execute("INSERT INTO manifest VALUES (?)", (json.dumps(metadata),))
        for attempt in range(10):
            try:
                os.replace(staged, path)
                break
            except PermissionError:
                if attempt == 9:
                    raise
                time.sleep(0.1)
        print(json.dumps(metadata, indent=2))
    finally:
        staged.unlink(missing_ok=True)
