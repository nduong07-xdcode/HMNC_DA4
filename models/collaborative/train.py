"""Item-item adjusted cosine with significance weighting, computed in sparse batches."""
from collections import Counter

import numpy as np
from scipy.sparse import csr_matrix
from sklearn.preprocessing import normalize

from models.artifact import arguments, publish, read_csv

PARAMS = dict(min_ratings=10, min_common=3, significance=10, candidates=60, top_k=20)


def fit(ratings, params):
    counts = Counter(int(r["movieId"]) for r in ratings)
    ids = np.array(sorted(i for i, n in counts.items() if n >= params["min_ratings"]))
    if len(ids) < 2:
        return
    selected = [r for r in ratings if counts[int(r["movieId"])] >= params["min_ratings"]]
    _, users = np.unique([int(r["userId"]) for r in selected], return_inverse=True)
    movies = np.searchsorted(ids, [int(r["movieId"]) for r in selected])
    values = np.array([float(r["rating"]) for r in selected])
    means = np.bincount(users, weights=values) / np.bincount(users)
    centered = csr_matrix((values - means[users], (movies, users)))
    unit = normalize(centered)
    observed = csr_matrix((np.ones(len(values), dtype=np.int32), (movies, users)), shape=unit.shape)
    for start in range(0, len(ids), 128):
        scores = (unit[start:start + 128] @ unit.T).toarray()
        overlap = (observed[start:start + 128] @ observed.T).toarray()
        for k, scores_row in enumerate(scores):
            source = start + k
            scores_row[source] = 0
            candidates = np.argsort(-scores_row, kind="stable")[:params["candidates"]]
            common = overlap[k, candidates]
            weighted = np.minimum(scores_row[candidates], 1) * np.minimum(common / params["significance"], 1)
            order = np.lexsort((ids[candidates], -common, -weighted))
            valid = [j for j in order if common[j] >= params["min_common"] and weighted[j] > 1e-9]
            for rank, j in enumerate(valid[:params["top_k"]], 1):
                yield int(ids[source]), rank, int(ids[candidates[j]]), float(weighted[j]), int(common[j])


if __name__ == "__main__":
    args = arguments(__file__)
    movies, ratings = [args.data / f"{table}.csv" for table in ("movies", "ratings")]
    publish(args.output, "collaborative", "1.0.0", [movies, ratings], PARAMS,
            [int(r["movieId"]) for r in read_csv(movies)], fit(read_csv(ratings), PARAMS))
