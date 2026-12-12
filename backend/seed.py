"""Import the MovieLens catalogue and its rating aggregates in one transaction."""
import argparse
import csv
import sqlite3
from collections import Counter
from contextlib import closing
from pathlib import Path

from backend.catalog import engine, movies, normalize, schema, title_year


def read_source(data):
    counts, totals = Counter(), Counter()
    with (data / "ratings.csv").open(encoding="utf-8", newline="") as stream:
        for row in csv.DictReader(stream):
            movie_id = int(row["movieId"])
            counts[movie_id] += 1
            totals[movie_id] += float(row["rating"])
    rows = []
    with (data / "movies.csv").open(encoding="utf-8", newline="") as stream:
        for row in csv.DictReader(stream):
            movie_id = int(row["movieId"])
            title, year = title_year(row["title"])
            genres = row["genres"].replace("(no genres listed)", "")
            rows.append(dict(movie_id=movie_id, title=title, year=year,
                             search_key=normalize(f"{row['title']} {title}"),
                             genres=f"|{genres}|", rating_count=counts[movie_id],
                             average_rating=round(totals[movie_id] / counts[movie_id], 4)
                             if counts[movie_id] else None))
    return rows


def publish(rows):
    if not rows:
        raise ValueError("The input catalogue is empty")
    with engine.begin() as db:
        schema.create_all(db)
        if engine.dialect.name == "postgresql":
            db.exec_driver_sql("LOCK TABLE movies IN SHARE ROW EXCLUSIVE MODE")
        db.execute(movies.delete())
        db.execute(movies.insert(), rows)
    print(f"{len(rows)} movies / {sum(row['rating_count'] for row in rows)} ratings")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, default=Path(__file__).resolve().parents[1] / "data/ml-latest-small")
    parser.add_argument("--from-snapshot", type=Path, help="Import a prepared catalogue into DATABASE_URL")
    args = parser.parse_args()
    if args.from_snapshot:
        with closing(sqlite3.connect(args.from_snapshot.resolve().as_uri() + "?mode=ro", uri=True)) as source:
            source.row_factory = sqlite3.Row
            rows = [dict(row) for row in source.execute("SELECT * FROM movies")]
    else:
        rows = read_source(args.data)
    publish(rows)
