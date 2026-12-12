import json
import os
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated

import httpx
from fastapi import FastAPI, HTTPException, Path as ApiPath, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field, ValidationError
from sqlalchemy import func, select
from sqlalchemy.exc import SQLAlchemyError

from backend.catalog import engine, movies, normalize, public_movie

Genre = Annotated[str, Field(max_length=40, pattern=r"^[^|]*$")]


class Movie(BaseModel):
    movie_id: int
    title: str
    year: int | None
    genres: list[str]
    average_rating: float | None
    rating_count: int


class Page(BaseModel):
    total: int
    items: list[Movie]


class ModelInfo(BaseModel):
    id: str
    name: str
    description: str


class RankedId(BaseModel):
    movie_id: int = Field(gt=0)
    rank: int = Field(ge=1, le=20)
    similarity: float = Field(gt=0, le=1)
    common_raters: int | None = Field(default=None, ge=0)


class ModelResult(BaseModel):
    model: str
    version: str
    movie_id: int
    items: list[RankedId] = Field(max_length=20)


class Recommendation(RankedId, Movie):
    pass


class Recommendations(BaseModel):
    model: str
    version: str
    movie: Movie
    items: list[Recommendation]


registry_file = Path(os.getenv("MODEL_REGISTRY", Path(__file__).with_name("registry.json")))
registry = {m["id"]: m for m in json.loads(registry_file.read_text(encoding="utf-8"))}


@asynccontextmanager
async def lifespan(app):
    mounts = {}
    for model, service in registry.items():
        socket_path = os.getenv(f"MODEL_{model.upper()}_SOCKET")
        if socket_path and not os.getenv(f"MODEL_{model.upper()}_URL"):
            mounts[service["url"]] = httpx.HTTPTransport(uds=socket_path)
    with httpx.Client(mounts=mounts, timeout=httpx.Timeout(10, connect=3), trust_env=False) as client:
        app.state.client = client
        yield
    engine.dispose()


app = FastAPI(title="MovieMatch · API danh mục và gợi ý", version="1.0", lifespan=lifespan)
origins = os.getenv("CORS_ORIGINS", "http://127.0.0.1:5173,http://localhost:5173")
app.add_middleware(CORSMiddleware, allow_origins=[v.strip() for v in origins.split(",")],
                   allow_methods=["GET"], allow_headers=["*"])


@app.get("/health")
def health():
    try:
        with engine.connect() as db:
            if db.execute(select(movies.c.movie_id).limit(1)).first() is None:
                raise HTTPException(503, "Danh mục phim còn trống.")
    except SQLAlchemyError as exc:
        raise HTTPException(503, "Danh mục phim chưa sẵn sàng.") from exc
    return {"status": "ok", "database": engine.dialect.name}


@app.get("/api/models", response_model=list[ModelInfo])
def models():
    return list(registry.values())


@app.get("/api/catalog")
def catalog():
    with engine.connect() as db:
        totals = db.execute(select(func.count(), func.sum(movies.c.rating_count)).select_from(movies)).one()
        groups = db.scalars(select(movies.c.genres).distinct())
        genres = sorted({g for group in groups for g in group.split("|") if g})
        years = db.scalars(select(movies.c.year).where(movies.c.year.is_not(None))
                           .distinct().order_by(movies.c.year.desc())).all()
    return {"movies": totals[0], "ratings": totals[1] or 0, "genres": genres, "years": years}


@app.get("/api/movies", response_model=Page)
def search(
    q: str = Query("", max_length=200),
    genre: list[Genre] | None = Query(None, max_length=40, description="Repeat to require every selected genre."),
    year: int | None = Query(None, ge=1000, le=9999, description="Exact release year."),
    offset: int = Query(0, ge=0, le=2_147_483_647),
    limit: int = Query(12, ge=1, le=100),
):
    filters = []
    if term := normalize(q):
        filters.append(movies.c.search_key.contains(term, autoescape=True))
    for name in {g.strip() for g in genre or [] if g.strip()}:
        filters.append(movies.c.genres.contains(f"|{name}|", autoescape=True))
    if year is not None:
        filters.append(movies.c.year == year)
    with engine.connect() as db:
        total = db.scalar(select(func.count()).select_from(movies).where(*filters))
        query = select(movies).where(*filters).order_by(movies.c.rating_count.desc(), movies.c.movie_id)
        items = [public_movie(r) for r in db.execute(query.limit(limit).offset(offset))]
    return {"total": total, "items": items}


@app.get("/api/movies/{movie_id}", response_model=Movie)
def movie(movie_id: int = ApiPath(gt=0, le=2_147_483_647)):
    with engine.connect() as db:
        row = db.execute(select(movies).where(movies.c.movie_id == movie_id)).first()
    if row is None:
        raise HTTPException(404, "Không tìm thấy phim.")
    return public_movie(row)


@app.get("/api/movies/{movie_id}/similar", response_model=Recommendations)
def similar(movie_id: int = ApiPath(gt=0, le=2_147_483_647), model: str = "collaborative", limit: int = Query(20, ge=1, le=20)):
    service = registry.get(model)
    if service is None:
        raise HTTPException(404, "Không tìm thấy mô hình.")
    source = movie(movie_id)
    address = os.getenv(f"MODEL_{model.upper()}_URL", service["url"]).rstrip("/")
    try:
        response = app.state.client.get(f"{address}/v1/movies/{movie_id}/similar", params={"limit": limit})
        response.raise_for_status()
        result = ModelResult.model_validate(response.json())
    except (httpx.RequestError, httpx.HTTPStatusError) as exc:
        raise HTTPException(503, "Mô hình đang tạm ngừng. Bạn có thể chọn mô hình khác.") from exc
    except (ValidationError, ValueError) as exc:
        raise HTTPException(502, "Kết quả từ mô hình không hợp lệ.") from exc
    ids = [item.movie_id for item in result.items]
    if (result.movie_id != movie_id or result.model != model or movie_id in ids
            or len(ids) != len(set(ids)) or len(ids) > limit
            or [item.rank for item in result.items] != list(range(1, len(ids) + 1))):
        raise HTTPException(502, "Thứ hạng từ mô hình không hợp lệ.")
    with engine.connect() as db:
        details = {r.movie_id: public_movie(r) for r in db.execute(select(movies).where(movies.c.movie_id.in_(ids)))}
    if len(details) != len(ids):
        raise HTTPException(502, "Danh mục phim và mô hình chưa đồng bộ.")
    return dict(model=model, version=result.version, movie=source,
                items=[details[i.movie_id] | i.model_dump() for i in result.items])
