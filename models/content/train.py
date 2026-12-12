"""TF-IDF over genres and community tags. Compute exact cosine top-k in bounded batches."""
from collections import defaultdict

import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer

from models.artifact import arguments, publish, read_csv

PARAMS = dict(top_k=20, genre_weight=2)


def fit(movies, tags, params):
    by_movie = defaultdict(list)
    for row in tags:
        tag = "_".join(row["tag"].lower().split())
        if tag:
            by_movie[int(row["movieId"])].append(f"tag:{tag}")
    ids = np.array([int(m["movieId"]) for m in movies])
    docs = []
    for movie_id, row in zip(ids, movies):
        genres = [f"genre:{g}" for g in row["genres"].split("|") if g and g != "(no genres listed)"]
        docs.append(" ".join(genres * params["genre_weight"] + by_movie[movie_id]))
    if not any(docs):
        return
    vectors = TfidfVectorizer(tokenizer=str.split, token_pattern=None, lowercase=False).fit_transform(docs)
    for start in range(0, len(ids), 96):
        scores = (vectors[start:start + 96] @ vectors.T).toarray()
        for j, row in enumerate(scores):
            source = start + j
            row[source] = 0
            # Input is sorted by movie ID, so equal scores have a reproducible order.
            for rank, target in enumerate(np.argsort(-row, kind="stable")[:params["top_k"]], 1):
                if row[target] <= 0:
                    break
                yield int(ids[source]), rank, int(ids[target]), min(float(row[target]), 1.0), None


if __name__ == "__main__":
    args = arguments(__file__)
    movies_path, tags_path = [args.data / f"{table}.csv" for table in ("movies", "tags")]
    movies = sorted(read_csv(movies_path), key=lambda r: int(r["movieId"]))
    publish(args.output, "content", "1.0.0", [movies_path, tags_path], PARAMS,
            [int(r["movieId"]) for r in movies], fit(movies, read_csv(tags_path), PARAMS))
