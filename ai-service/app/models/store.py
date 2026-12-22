"""Model persistence (joblib) + metadata. Nothing is reported as trained unless a model file exists."""
import json
import os
import threading
import joblib

MODEL_DIR = os.environ.get("MODEL_DIR", "trained_models")
MODEL_PATH = os.path.join(MODEL_DIR, "waste_model.joblib")
META_PATH = os.path.join(MODEL_DIR, "waste_model.json")
_lock = threading.Lock()
_cache = {"model": None, "meta": None}


def save(model, meta: dict):
    os.makedirs(MODEL_DIR, exist_ok=True)
    with _lock:
        joblib.dump(model, MODEL_PATH)
        with open(META_PATH, "w") as f:
            json.dump(meta, f, indent=2)
        _cache["model"], _cache["meta"] = model, meta


def load():
    with _lock:
        if _cache["model"] is None and os.path.exists(MODEL_PATH) and os.path.exists(META_PATH):
            _cache["model"] = joblib.load(MODEL_PATH)
            with open(META_PATH) as f:
                _cache["meta"] = json.load(f)
        return _cache["model"], _cache["meta"]


def reset_cache():
    with _lock:
        _cache["model"] = _cache["meta"] = None
