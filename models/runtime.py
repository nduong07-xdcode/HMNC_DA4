"""HTTP v1 adapter. Serving requires only FastAPI and the module's index."""
import json
import os
import sqlite3
from contextlib import closing, contextmanager
from pathlib import Path
from typing import Annotated

from fastapi import FastAPI, HTTPException, Path as PathParam, Query
from pydantic import BaseModel, Field


class Neighbor(BaseModel):
    rank: int
    movie_id: int
    similarity: float
    common_raters: int | None


class Ranking(BaseModel):
    model: str
    version: str
    movie_id: int
    items: list[Neighbor]


class Favorites(BaseModel):
    movie_ids: list[Annotated[int, Field(strict=True, gt=0, le=2_147_483_647)]] = Field(max_length=10_000)


class Candidate(BaseModel):
    movie_id: int
    score: float
    source_id: int


class FavoriteRanking(BaseModel):
    model: str
    version: str
    items: list[Candidate]


def favorite_candidates(db, movie_ids):
    """Sum reciprocal ranks across favorites and retain the best match as evidence."""
    saved = set(movie_ids)
    sources = sorted(saved)
    scores = {}
    best = {}
    # Small batches work with SQLite builds limited to 999 bind parameters.
    for start in range(0, len(sources), 500):
        batch = sources[start:start + 500]
        placeholders = ",".join("?" for _ in batch)
        rows = db.execute(f"""
            SELECT source, target, rank FROM neighbors
            WHERE source IN ({placeholders}) ORDER BY source, rank
        """, batch)
        for source, target, rank in rows:
            if target in saved:
                continue
            scores[target] = scores.get(target, 0.0) + 1 / (10 + rank)
            if target not in best or rank < best[target][0]:
                best[target] = (rank, source)
    return [Candidate(movie_id=target, score=score, source_id=best[target][1])
            for target, score in scores.items()]


def create_api(model: str, module_file: str):
    app = FastAPI(title=f"MovieMatch · {model}", version="1.0")
    artifact = Path(os.environ.get("MODEL_ARTIFACT", Path(module_file).with_name("model.sqlite3")))

    @contextmanager
    def snapshot():
        try:
            with closing(sqlite3.connect(artifact.resolve().as_uri() + "?mode=ro", uri=True)) as db:
                db.row_factory = sqlite3.Row
                metadata = json.loads(db.execute("SELECT metadata FROM manifest").fetchone()[0])
                if metadata["model"] != model:
                    raise ValueError("Model mismatch")
                yield db, metadata
        except (sqlite3.Error, ValueError, TypeError, KeyError) as exc:
            raise HTTPException(503, "Bản huấn luyện chưa sẵn sàng.") from exc

    @app.get("/health")
    def health():
        with snapshot() as (_, metadata):
            return {"status": "ok", "model": model, "version": metadata["version"]}

    @app.get("/v1/metadata")
    def info():
        with snapshot() as (_, metadata):
            return metadata

    @app.post("/v1/recommendations/favorites", response_model=FavoriteRanking)
    def from_favorites(favorites: Favorites):
        with snapshot() as (db, metadata):
            return dict(model=model, version=metadata["version"],
                        items=favorite_candidates(db, favorites.movie_ids))

    @app.get("/v1/movies/{movie_id}/similar", response_model=Ranking)
    def similar(movie_id: int = PathParam(gt=0, le=2_147_483_647), limit: int = Query(20, ge=1, le=20)):
        with snapshot() as (db, metadata):
            if not db.execute("SELECT 1 FROM movies WHERE id=?", (movie_id,)).fetchone():
                raise HTTPException(404, "Phim không có trong bộ dữ liệu của mô hình.")
            rows = db.execute("""SELECT rank, target AS movie_id, score AS similarity, common_raters
                                 FROM neighbors WHERE source=? ORDER BY rank LIMIT ?""", (movie_id, limit))
            return dict(model=model, version=metadata["version"], movie_id=movie_id,
                        items=[dict(row) for row in rows])
    return app
