import datetime as dt
import numpy as np
import pandas as pd
from sklearn.ensemble import GradientBoostingRegressor
from sklearn.metrics import mean_absolute_error, mean_squared_error
from ..preprocessing.features import build_training_frame, FEATURES
from ..models import store


def train(readings: list, include_simulated: bool, min_samples: int = 300) -> dict:
    """Train on chronological 80/20 split; report MAE/RMSE on the held-out latest 20% (no leakage)."""
    df = pd.DataFrame(readings)
    if df.empty:
        return {"trained": False, "reason": "No readings supplied.", "samples": 0}
    sim_used = bool(include_simulated and df.get("simulated", pd.Series(dtype=bool)).fillna(False).any())
    if not include_simulated and "simulated" in df:
        df = df[~df["simulated"].fillna(False)]
    frame = build_training_frame(df)
    n = len(frame)
    if n < min_samples:
        return {"trained": False, "samples": int(n), "min_samples": int(min_samples),
                "reason": f"Only {n} usable training examples (need {min_samples}). Baseline predictions stay in use."}
    cut = int(n * 0.8)
    tr, te = frame.iloc[:cut], frame.iloc[cut:]
    model = GradientBoostingRegressor(n_estimators=200, max_depth=3, learning_rate=0.08, subsample=0.8, random_state=42)
    model.fit(tr[FEATURES], tr["target_delta"])
    pred = model.predict(te[FEATURES])
    mae = float(mean_absolute_error(te["target_delta"], pred))
    rmse = float(np.sqrt(mean_squared_error(te["target_delta"], pred)))
    naive_mae = float(mean_absolute_error(te["target_delta"], np.zeros(len(te))))  # "no change" benchmark
    # refit on all data for production use
    model.fit(frame[FEATURES], frame["target_delta"])
    version = "gbr-" + dt.datetime.now(dt.timezone.utc).strftime("%Y%m%d%H%M%S")
    meta = {"trained": True, "version": version, "trained_at": dt.datetime.now(dt.timezone.utc).isoformat(),
            "samples": int(n), "train_samples": int(len(tr)), "test_samples": int(len(te)),
            "mae": round(mae, 3), "rmse": round(rmse, 3), "naive_mae": round(naive_mae, 3),
            "beats_naive": mae < naive_mae, "trained_on_simulated": sim_used,
            "bins": int(frame["bin_id"].nunique()), "algorithm": "GradientBoostingRegressor (delta-level, multi-horizon)"}
    store.save(model, meta)
    return meta
