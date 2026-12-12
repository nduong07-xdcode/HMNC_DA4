"""Evaluate the item-to-item task on unseen users without changing deployed artifacts."""
import argparse
import json
import random
from collections import Counter, defaultdict

from models.artifact import ROOT, read_csv
from models.collaborative import train as collaborative
from models.content import train as content


def measure(cases, recommend):
    hits = covered = 0
    recalls = []
    for anchor, targets in cases:
        suggestions = set(recommend(anchor))
        matches = len(suggestions & targets)
        hits += matches > 0
        covered += bool(suggestions)
        recalls.append(matches / len(targets))
    return {key: round(value / len(cases), 4) for key, value in
            (("coverage", covered), ("hit_rate_at_20", hits), ("recall_at_20", sum(recalls)))}


def evaluate(data):
    ratings = read_csv(data / "ratings.csv")
    users = sorted({int(row["userId"]) for row in ratings})
    held_out = set(random.Random(42).sample(users, max(1, len(users) // 5)))
    train = []
    liked = defaultdict(list)
    for row in ratings:
        user = int(row["userId"])
        if user not in held_out:
            train.append(row)
        elif float(row["rating"]) >= 4:
            liked[user].append((int(row["timestamp"]), int(row["movieId"])))
    cases = []
    for history in liked.values():
        first_time, anchor = min(history)
        targets = {movie for timestamp, movie in history if timestamp > first_time and movie != anchor}
        if targets:
            cases.append((anchor, targets))
    if not cases:
        raise ValueError("No eligible held-out user histories")
    movies = sorted(read_csv(data / "movies.csv"), key=lambda row: int(row["movieId"]))
    tags = [row for row in read_csv(data / "tags.csv") if int(row["userId"]) not in held_out]
    counts = Counter(int(row["movieId"]) for row in train)
    popular = sorted(counts, key=lambda movie: (-counts[movie], movie))[:21]
    results = {"popular": measure(cases, lambda anchor: [m for m in popular if m != anchor][:20])}
    anchors = {anchor for anchor, _ in cases}
    for name, edges in (("collaborative", collaborative.fit(train, collaborative.PARAMS)),
                        ("content", content.fit(movies, tags, content.PARAMS))):
        by_anchor = defaultdict(list)
        for source, _, target, _, _ in edges:
            if source in anchors:
                by_anchor[source].append(target)
        results[name] = measure(cases, lambda anchor: by_anchor[anchor])
    return dict(seed=42, train_users=len(users) - len(held_out), held_out_users=len(held_out),
                eligible_users=len(cases), results=results)


if __name__ == "__main__":
    from pathlib import Path

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, default=ROOT / "data/ml-latest-small")
    print(json.dumps(evaluate(parser.parse_args().data), indent=2))
