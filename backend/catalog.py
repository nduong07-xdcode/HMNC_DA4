import os
import re
import unicodedata
from pathlib import Path

from sqlalchemy import Column, Float, Integer, MetaData, String, Table, create_engine

SNAPSHOT = Path(__file__).with_name("catalog.sqlite3").resolve()
url = os.environ.get("DATABASE_URL", f"sqlite:///{SNAPSHOT.as_posix()}")
for prefix in ("postgres://", "postgresql://"):
    if url.startswith(prefix):
        url = url.replace(prefix, "postgresql+psycopg://", 1)
        break
engine = create_engine(url, pool_pre_ping=True)
schema = MetaData()
movies = Table("movies", schema,
    Column("movie_id", Integer, primary_key=True, autoincrement=False),
    Column("title", String, nullable=False), Column("search_key", String, nullable=False),
    Column("year", Integer), Column("genres", String, nullable=False),
    Column("average_rating", Float), Column("rating_count", Integer, nullable=False))


def normalize(text):
    text = unicodedata.normalize("NFKD", text.casefold())
    return " ".join("".join(c for c in text if not unicodedata.combining(c)).split())


def title_year(raw):
    match = re.search(r"\s*\((\d{4})\)\s*$", raw)
    title = raw[:match.start()] if match else raw.strip()
    title = re.sub(r"^(.+?), (The|An|A)(?=\s*\(|$)", r"\2 \1", title)
    return title, int(match[1]) if match else None


def public_movie(row):
    return dict(movie_id=row.movie_id, title=row.title, year=row.year,
                genres=row.genres.strip("|").split("|") if row.genres.strip("|") else [],
                average_rating=row.average_rating, rating_count=row.rating_count)
