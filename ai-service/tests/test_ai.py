"""Run: python -m unittest discover -s tests  (from ai-service/)"""
import os, sys, tempfile, unittest
import numpy as np, pandas as pd
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
os.environ["AI_SERVICE_KEY"] = "k"
os.environ["MODEL_DIR"] = tempfile.mkdtemp()
from app import create_app          # noqa: E402
from app.models import store       # noqa: E402


def synthetic(days=14, bins=4, seed=1):
    rng = np.random.default_rng(seed)
    rows, end = [], pd.Timestamp.now(tz="UTC").floor("30min")
    for b in range(1, bins + 1):
        level, base = rng.uniform(0, 30), rng.uniform(0.6, 1.8)
        for t in pd.date_range(end - pd.Timedelta(days=days), end, freq="30min"):
            level += base * (1.4 if 8 <= t.hour <= 20 else 0.5) * 0.5 + rng.normal(0, 0.2)
            if level >= 95:
                level = rng.uniform(2, 6)
            rows.append({"bin_id": b, "t": t.isoformat(), "level": round(float(level), 1), "simulated": True})
    return rows


class T(unittest.TestCase):
    def setUp(self):
        store.reset_cache()
        for f in ("waste_model.joblib", "waste_model.json"):
            p = os.path.join(os.environ["MODEL_DIR"], f)
            if os.path.exists(p): os.remove(p)
        self.c = create_app().test_client(); self.h = {"X-AI-Key": "k"}

    def test_auth_required(self):
        self.assertEqual(self.c.get("/model/status").status_code, 401)
        self.assertEqual(self.c.get("/health").status_code, 200)

    def test_untrained_status_is_honest(self):
        r = self.c.get("/model/status", headers=self.h).get_json()
        self.assertFalse(r["trained"])

    def test_insufficient_data_does_not_train(self):
        r = self.c.post("/train", headers=self.h, json={"readings": synthetic(days=1, bins=1), "include_simulated": True}).get_json()
        self.assertFalse(r["trained"]); self.assertIn("reason", r)

    def test_simulated_excluded_by_default(self):
        r = self.c.post("/train", headers=self.h, json={"readings": synthetic()}).get_json()
        self.assertFalse(r["trained"])      # all rows simulated -> nothing left

    def test_baseline_when_untrained(self):
        data = [d for d in synthetic(days=1, bins=1)][-12:]
        item = {"bin_id": 1, "current_level": data[-1]["level"], "full_threshold": 90, "readings": [{"t": d["t"], "level": d["level"]} for d in data]}
        p = self.c.post("/predict", headers=self.h, json={"bins": [item]}).get_json()["predictions"][0]
        self.assertEqual(p["method"], "baseline"); self.assertIn("Not a trained model", p["note"])

    def test_train_then_predict_uses_model_with_metrics(self):
        rows = synthetic()
        r = self.c.post("/train", headers=self.h, json={"readings": rows, "include_simulated": True, "min_samples": 300}).get_json()
        self.assertTrue(r["trained"], r); self.assertIn("mae", r); self.assertIn("rmse", r); self.assertTrue(r["trained_on_simulated"])
        b1 = [x for x in rows if x["bin_id"] == 1][-48:]
        item = {"bin_id": 1, "current_level": b1[-1]["level"], "full_threshold": 90, "readings": [{"t": x["t"], "level": x["level"]} for x in b1]}
        p = self.c.post("/predict", headers=self.h, json={"bins": [item]}).get_json()["predictions"][0]
        self.assertEqual(p["method"], "ml_model"); self.assertIsNotNone(p["error_margin"])
        self.assertEqual(len(p["horizons"]), 7)
        self.assertEqual(self.c.get("/model/status", headers=self.h).get_json()["trained"], True)

    def test_route_endpoint_without_ortools_is_501_or_validates(self):
        from app.services import routing
        r = self.c.post("/route", headers=self.h, json={})
        self.assertEqual(r.status_code, 400 if routing.available() else 501)
        self.assertEqual(self.c.post("/route", json={}).status_code, 401)

    @unittest.skipUnless(__import__("importlib").util.find_spec("ortools"), "OR-Tools not installed")
    def test_ortools_respects_capacity(self):
        depot = {"lat": 33.68, "lng": 73.04}
        bins = [{"id": f"b{i}", "lat": 33.68 + i * 0.01, "lng": 73.04, "load": 100, "priority": 50 + i} for i in range(6)]
        r = self.c.post("/route", headers=self.h, json={"depot": depot, "bins": bins, "vehicles": [{"id": "v1", "capacity_liters": 300}, {"id": "v2", "capacity_liters": 300}]}).get_json()
        seen = [s for x in r["routes"] for s in x["stops"]]
        self.assertEqual(len(seen) + len(r["unassigned"]), 6); self.assertEqual(len(set(seen)), len(seen))
        for x in r["routes"]: self.assertLessEqual(len(x["stops"]) * 100, 300)

    def test_validation(self):
        self.assertEqual(self.c.post("/predict", headers=self.h, json={}).status_code, 400)


if __name__ == "__main__":
    unittest.main()
