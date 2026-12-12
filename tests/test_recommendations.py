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
