import json
import os
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated, Literal

import httpx
from fastapi import FastAPI, HTTPException, Path as ApiPath, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field, ValidationError
from sqlalchemy import case, func, select
from sqlalchemy.exc import SQLAlchemyError

from backend.catalog import engine, movies, normalize, public_movie

Genre = Annotated[str, Field(max_length=40, pattern=r"^[^|]*$")]
MovieId = Annotated[int, Field(strict=True, gt=0, le=2_147_483_647)]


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


class Favorites(BaseModel):
    movie_ids: list[MovieId] = Field(max_length=10_000)


class Candidate(BaseModel):
    movie_id: MovieId
    score: float = Field(gt=0, allow_inf_nan=False)
    source_id: MovieId


class FavoriteRanking(BaseModel):
    model: str
    version: str
    items: list[Candidate] = Field(max_length=10_000)


class Reason(BaseModel):
    model: str
    source_id: MovieId


class Suggestion(Movie):
    reasons: list[Reason]
    score: float


class Suggestions(BaseModel):
    versions: dict[str, str]
    unavailable: list[str]
    items: list[Suggestion]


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
                   allow_methods=["GET", "POST"], allow_headers=["*"])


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
    year_min: int | None = Query(None, ge=1000, le=9999),
    year_max: int | None = Query(None, ge=1000, le=9999),
    rating_min: float | None = Query(None, ge=0, le=5),
    rating_max: float | None = Query(None, ge=0, le=5),
    votes_min: int = Query(0, ge=0, le=2_147_483_647),
    sort: Literal["popular", "rating", "recent", "title"] = "popular",
    offset: int = Query(0, ge=0, le=2_147_483_647),
    limit: int = Query(12, ge=1, le=100),
):
    filters = []
    if term := normalize(q):
        filters.append(movies.c.search_key.contains(term, autoescape=True))
    for name in {g.strip() for g in genre or [] if g.strip()}:
        filters.append(movies.c.genres.contains(f"|{name}|", autoescape=True))
    if year is not None:
        if year_min is not None or year_max is not None:
            raise HTTPException(422, "Chỉ chọn một năm hoặc một khoảng năm.")
        year_min = year_max = year
    for column, lower, upper, label in (
        (movies.c.year, year_min, year_max, "năm ra mắt"),
        (movies.c.average_rating, rating_min, rating_max, "điểm phim"),
    ):
        if lower is not None and upper is not None and lower > upper:
            raise HTTPException(422, f"Khoảng {label} phải đi từ thấp đến cao.")
        if lower is not None:
            filters.append(column >= lower)
        if upper is not None:
            filters.append(column <= upper)
    if votes_min:
        filters.append(movies.c.rating_count >= votes_min)
    order = {
        "popular": (movies.c.rating_count.desc(),),
        "rating": (case((movies.c.average_rating.is_(None), 1), else_=0),
                   movies.c.average_rating.desc(), movies.c.rating_count.desc()),
        "recent": (case((movies.c.year.is_(None), 1), else_=0),
                   movies.c.year.desc(), movies.c.rating_count.desc()),
        "title": (movies.c.search_key,),
    }[sort]
    with engine.connect() as db:
        total = db.scalar(select(func.count()).select_from(movies).where(*filters))
        query = select(movies).where(*filters).order_by(*order, movies.c.movie_id)
        items = [public_movie(r) for r in db.execute(query.limit(limit).offset(offset))]
    return {"total": total, "items": items}


@app.get("/api/movies/{movie_id}", response_model=Movie)
def movie(movie_id: int = ApiPath(gt=0, le=2_147_483_647)):
    with engine.connect() as db:
        row = db.execute(select(movies).where(movies.c.movie_id == movie_id)).first()
    if row is None:
        raise HTTPException(404, "Không tìm thấy phim.")
    return public_movie(row)


def request_model(model, method, path, schema, **kwargs):
    address = os.getenv(f"MODEL_{model.upper()}_URL", registry[model]["url"]).rstrip("/")
    try:
        response = app.state.client.request(method, address + path, **kwargs)
        response.raise_for_status()
        result = schema.model_validate(response.json())
        if result.model != model:
            raise ValueError("Model mismatch")
        return result
    except (httpx.RequestError, httpx.HTTPStatusError) as exc:
        raise HTTPException(503, "Mô hình đang tạm ngừng. Bạn có thể chọn mô hình khác.") from exc
    except (ValidationError, ValueError) as exc:
        raise HTTPException(502, "Kết quả từ mô hình không hợp lệ.") from exc


def movie_details(ids):
    with engine.connect() as db:
        details = {r.movie_id: public_movie(r) for r in db.execute(select(movies).where(movies.c.movie_id.in_(ids)))}
    if len(details) != len(ids):
        raise HTTPException(502, "Danh mục phim và mô hình chưa đồng bộ.")
    return details


@app.post("/api/recommendations/favorites", response_model=Suggestions)
def recommend_favorites(favorites: Favorites, limit: int = Query(40, ge=1, le=100)):
    saved = set(favorites.movie_ids)
    if not saved:
        return Suggestions(versions={}, unavailable=[], items=[])

    payload = {"movie_ids": sorted(saved)}
    versions = {}
    unavailable = []
    scores = {}
    reasons = {}
    for model in ("collaborative", "content"):
        if model not in registry:
            unavailable.append(model)
            continue
        try:
            result = request_model(model, "POST", "/v1/recommendations/favorites",
                                   FavoriteRanking, json=payload)
        except HTTPException:
            unavailable.append(model)
            continue
        # Validate the entire batch before allowing it to influence the combined order.
        targets = {item.movie_id for item in result.items}
        if (len(targets) != len(result.items) or targets & saved
                or any(item.source_id not in saved for item in result.items)):
            unavailable.append(model)
            continue
        versions[model] = result.version
        for item in result.items:
            scores[item.movie_id] = scores.get(item.movie_id, 0.0) + item.score
            reasons.setdefault(item.movie_id, []).append(Reason(model=model, source_id=item.source_id))

    if not versions:
        raise HTTPException(503, "Chưa thể lấy gợi ý từ hai mô hình. Vui lòng thử lại.")
    ranked = sorted(scores, key=lambda mid: (-scores[mid], mid))[:limit]
    details = movie_details(ranked)
    items = [Suggestion(**details[mid], score=scores[mid], reasons=reasons[mid]) for mid in ranked]
    return Suggestions(versions=versions, unavailable=unavailable, items=items)


@app.get("/api/movies/{movie_id}/similar", response_model=Recommendations)
def similar(movie_id: int = ApiPath(gt=0, le=2_147_483_647), model: str = "collaborative", limit: int = Query(20, ge=1, le=20)):
    if model not in registry:
        raise HTTPException(404, "Không tìm thấy mô hình.")
    source = movie(movie_id)
    result = request_model(model, "GET", f"/v1/movies/{movie_id}/similar", ModelResult, params={"limit": limit})
    ids = [item.movie_id for item in result.items]
    if (result.movie_id != movie_id or movie_id in ids or len(ids) != len(set(ids)) or len(ids) > limit
            or [item.rank for item in result.items] != list(range(1, len(ids) + 1))):
        raise HTTPException(502, "Thứ hạng từ mô hình không hợp lệ.")
    details = movie_details(ids)
    return dict(model=model, version=result.version, movie=source,
                items=[details[i.movie_id] | i.model_dump() for i in result.items])
