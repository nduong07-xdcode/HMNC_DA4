"""Contract, model failure isolation and safe retraining on the bundled release."""
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient

from backend.api import app
from models.artifact import publish
from models.collaborative.api import app as collaborative
from models.content.api import app as content


class Contracts(unittest.TestCase):
    def test_inclusive_ranges_and_multiple_genres(self):
        filters = {"year_min": 1995, "year_max": 2000, "rating_min": 3.5, "rating_max": 4,
                   "genre": ["Animation", "Comedy"]}
        with TestClient(app) as gateway:
            result = gateway.get("/api/movies", params=filters).json()
            self.assertEqual(result["total"], 10)
            for movie in result["items"]:
                self.assertTrue(1995 <= movie["year"] <= 2000)
                self.assertTrue(3.5 <= movie["average_rating"] <= 4)
                self.assertTrue({"Animation", "Comedy"}.issubset(movie["genres"]))
            exact = gateway.get("/api/movies?q=Toy+Story&year_min=1995&year_max=1995"
                                "&rating_min=3.9209&rating_max=3.9209").json()
            self.assertEqual([item["movie_id"] for item in exact["items"]], [1])
            self.assertEqual(gateway.get("/api/movies?rating_max=0").json()["total"], 0)
            for query in ("year_min=2000&year_max=1990", "rating_min=4&rating_max=3",
                          "year=1995&year_min=1990", "rating_min=-1", "rating_max=5.1"):
                self.assertEqual(gateway.get("/api/movies?" + query).status_code, 422)

    def test_favorites_fuse_both_models_and_exclude_saved_movies(self):
        path = "/api/recommendations/favorites"
        with TestClient(app) as gateway, TestClient(collaborative) as cf, TestClient(content) as tfidf:
            offline = set()

            def forward(request):
                if request.url.port in offline:
                    raise httpx.ConnectError("offline", request=request)
                service = cf if request.url.port == 8011 else tfidf
                response = service.post(request.url.path, content=request.content,
                                        headers={"content-type": "application/json"})
                return httpx.Response(response.status_code, json=response.json())

            with httpx.Client(transport=httpx.MockTransport(forward)) as internal:
                with patch.object(app.state, "client", internal):
                    self.assertEqual(gateway.post(path, json={"movie_ids": []}).json()["items"], [])
                    self.assertEqual(gateway.post(path, json={"movie_ids": [-1]}).status_code, 422)
                    saved = [1, 3114, 260]
                    result = gateway.post(path, json={"movie_ids": saved}).json()
                    self.assertEqual(set(result["versions"]), {"collaborative", "content"})
                    self.assertFalse(result["unavailable"])
                    self.assertEqual(result, gateway.post(path, json={"movie_ids": [260, 3114, 1, 1]}).json())
                    ids = [item["movie_id"] for item in result["items"]]
                    self.assertTrue(ids)
                    self.assertEqual(len(ids), len(set(ids)))
                    self.assertFalse(set(ids).intersection(saved))
                    scores = [item["score"] for item in result["items"]]
                    self.assertEqual(scores, sorted(scores, reverse=True))
                    self.assertTrue(any(len(item["reasons"]) == 2 for item in result["items"]))
                    for item in result["items"]:
                        for reason in item["reasons"]:
                            self.assertIn(reason["source_id"], saved)
                    single = gateway.post(path + "?limit=1", json={"movie_ids": [1]}).json()["items"]
                    self.assertEqual([movie["movie_id"] for movie in single], [3114])
                    self.assertAlmostEqual(single[0]["score"], 1 / 11 + 1 / 12)
                    offline.add(8011)
                    partial = gateway.post(path, json={"movie_ids": saved}).json()
                    self.assertEqual(partial["unavailable"], ["collaborative"])
                    self.assertEqual(set(partial["versions"]), {"content"})
                    self.assertTrue(partial["items"])
                    offline.add(8012)
                    self.assertEqual(gateway.post(path, json={"movie_ids": saved}).status_code, 503)

    def test_genres_and_release_year(self):
        with TestClient(app) as gateway:
            catalog = gateway.get("/api/catalog").json()
            self.assertIn(1995, catalog["years"])
            self.assertEqual(catalog["years"], sorted(set(catalog["years"]), reverse=True))
            self.assertIn("Animation", catalog["genres"])

            filters = {"genre": ["Animation", "Comedy"], "year": 1995}
            result = gateway.get("/api/movies", params=filters).json()
            self.assertEqual(result["total"], 5)
            for movie in result["items"]:
                self.assertEqual(movie["year"], 1995)
                self.assertTrue({"Animation", "Comedy"}.issubset(movie["genres"]))
            page = gateway.get("/api/movies", params=filters | {"limit": 2, "offset": 2}).json()
            self.assertEqual(page["total"], result["total"])
            self.assertEqual(page["items"], result["items"][2:4])

            toy = gateway.get("/api/movies", params=filters | {"q": "Toy Story"}).json()
            self.assertEqual([movie["movie_id"] for movie in toy["items"]], [1])
            single = gateway.get("/api/movies?q=Toy%20Story&genre=Animation").json()
            self.assertGreater(single["total"], toy["total"])
            none = gateway.get("/api/movies?q=Toy%20Story&genre=Animation&genre=Horror").json()
            self.assertEqual(none, {"total": 0, "items": []})
            self.assertEqual(gateway.get("/api/movies?year=99").status_code, 422)
            self.assertEqual(gateway.get("/api/movies?genre=Action%7CDrama").status_code, 422)

    def test_catalog_and_independent_services(self):
        with TestClient(app) as gateway, TestClient(collaborative) as cf, TestClient(content) as tfidf:
            def forward(request):
                service = cf if request.url.port == 8011 else tfidf
                if request.url.host == "unavailable.invalid":
                    raise httpx.ConnectError("offline", request=request)
                upstream = service.get(request.url.raw_path.decode())
                return httpx.Response(upstream.status_code, json=upstream.json())

            with httpx.Client(transport=httpx.MockTransport(forward)) as internal:
                with patch.object(app.state, "client", internal):
                    self.assertEqual(gateway.get("/health").status_code, 200)
                    self.assertEqual(gateway.get("/api/movies?q=Toy%20Story").json()["items"][0]["movie_id"], 1)
                    self.assertEqual(gateway.get("/api/movies?q=%25").json()["total"], 0)
                    self.assertEqual(gateway.get("/api/movies/999999999/similar").status_code, 404)
                    self.assertEqual(gateway.get("/api/movies/1/similar?limit=21").status_code, 422)
                    for model in ("collaborative", "content"):
                        result = gateway.get(f"/api/movies/1/similar?model={model}&limit=3").json()
                        self.assertEqual(result["model"], model)
                        items = result["items"]
                        self.assertEqual([item["rank"] for item in items], [1, 2, 3])
                        self.assertNotIn(1, {item["movie_id"] for item in items})
                        scores = [item["similarity"] for item in items]
                        self.assertEqual(scores, sorted(scores, reverse=True))
                        self.assertTrue(result["version"])
                    self.assertEqual(cf.get("/v1/movies/4/similar").json()["items"], [])
                    self.assertTrue(tfidf.get("/v1/movies/4/similar").json()["items"])
                    with patch.dict(os.environ, MODEL_COLLABORATIVE_URL="http://unavailable.invalid:8011"):
                        self.assertEqual(gateway.get("/api/movies/1/similar").status_code, 503)
                        self.assertEqual(gateway.get("/api/movies/1/similar?model=content").status_code, 200)
                        self.assertEqual(gateway.get("/api/movies?q=Toy").status_code, 200)

    def test_failed_training_preserves_published_index(self):
        def failing_fit():
            yield 1, 1, 2, 0.5, 3
            raise ValueError("interrupted")

        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "model.sqlite3"
            publish(path, "test", "1", [], {}, [1, 2], [(1, 1, 2, 0.8, 4)])
            before = path.read_bytes()
            with self.assertRaisesRegex(ValueError, "interrupted"):
                publish(path, "test", "2", [], {}, [1, 2], failing_fit())
            self.assertEqual(before, path.read_bytes())
            self.assertFalse(list(path.parent.glob("*.building")))
