"""HTTP v1 adapter. Serving requires only FastAPI and the module's index."""
import json
import os
import sqlite3
from contextlib import closing, contextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, Path as PathParam, Query
from pydantic import BaseModel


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
