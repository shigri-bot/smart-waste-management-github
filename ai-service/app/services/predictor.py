import pandas as pd
from ..models import baseline, store
from ..preprocessing.features import HORIZONS, FEATURES, current_features


def _ml(model, meta, feats, level, full_threshold):
    rows = pd.DataFrame([{**feats, "horizon": h} for h in HORIZONS])[FEATURES]
    deltas = model.predict(rows)
    hz = [{"hours": h, "level": round(float(min(100, max(level, level + d))), 1)} for h, d in zip(HORIZONS, deltas)]
    hours_full = None
    if level >= full_threshold:
        hours_full = 0.0
    else:
        prev_h, prev_l = 0, level
        for p in hz:
            if p["level"] >= full_threshold:  # linear interpolation inside the crossing interval
                span = p["level"] - prev_l
                hours_full = round(prev_h + (p["hours"] - prev_h) * ((full_threshold - prev_l) / span if span > 0 else 1), 2)
                break
            prev_h, prev_l = p["hours"], p["level"]
    mae = meta["mae"]
    conf = "high" if (meta["beats_naive"] and mae < 3 and not meta["trained_on_simulated"]) else "medium" if meta["beats_naive"] else "low"
    note = f"Trained model {meta['version']} (held-out MAE {mae} pts, RMSE {meta['rmse']})."
    if meta["trained_on_simulated"]:
        note += " Trained partly on SIMULATED data."
    return {"method": "ml_model", "horizons": hz, "hours_until_full": hours_full, "confidence": conf,
            "error_margin": mae, "model_version": meta["version"], "trained_on_simulated": meta["trained_on_simulated"], "note": note}


def predict_bin(item: dict, now: pd.Timestamp) -> dict:
    level = float(item["current_level"])
    thr = float(item.get("full_threshold", 90))
    readings = item.get("readings", [])
    model, meta = store.load()
    out = None
    if model is not None:
        feats = current_features(readings, now, level)
        if feats:
            out = _ml(model, meta, feats, level, thr)
    if out is None:
        out = baseline.predict(level, readings, HORIZONS, thr)
    if out is None:
        out = {"method": "baseline", "horizons": [{"hours": h, "level": level} for h in HORIZONS], "hours_until_full": None,
               "confidence": "low", "error_margin": None, "model_version": "baseline-linear-v1",
               "note": "Not enough recent readings to estimate a filling rate; the level is shown unchanged."}
    out.setdefault("trained_on_simulated", False)
    out.update({"bin_id": item["bin_id"], "current_level": level})
    return out
