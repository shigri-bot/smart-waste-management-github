"""Baseline predictor: linear filling rate since the last collection. Always labelled method='baseline'."""
import numpy as np
import pandas as pd
from ..preprocessing.features import clean, DROP_THRESHOLD


def fill_rate(readings: list, max_hours: float = 8.0):
    """Return (rate_pts_per_hour, n_points, r2) from the most recent *monotone* segment, or (None, n, 0)."""
    if len(readings) < 3:
        return None, len(readings), 0.0
    df = pd.DataFrame(readings)
    df["bin_id"] = 0
    df = clean(df)
    if len(df) < 3:
        return None, len(df), 0.0
    drops = df.index[df["level"].diff() <= -DROP_THRESHOLD]
    if len(drops):
        df = df.loc[drops[-1]:]  # keep only data after the last collection
    df = df[df["t"] >= df["t"].iloc[-1] - pd.Timedelta(hours=max_hours)]
    if len(df) < 3:
        return None, len(df), 0.0
    x = (df["t"] - df["t"].iloc[0]).dt.total_seconds().values / 3600.0
    y = df["level"].values
    if x.max() - x.min() < 0.5:
        return None, len(df), 0.0
    slope, intercept = np.polyfit(x, y, 1)
    ss_res = float(np.sum((y - (slope * x + intercept)) ** 2))
    ss_tot = float(np.sum((y - y.mean()) ** 2)) or 1e-9
    return float(slope), len(df), max(0.0, 1 - ss_res / ss_tot)


def predict(current_level, readings, horizons, full_threshold):
    rate, n, r2 = fill_rate(readings)
    if rate is None:
        return None
    rate = max(rate, 0.0)
    hz = [{"hours": h, "level": round(min(100.0, current_level + rate * h), 1)} for h in horizons]
    hours_full = None
    if current_level >= full_threshold:
        hours_full = 0.0
    elif rate > 0.05:
        t = (full_threshold - current_level) / rate
        hours_full = round(t, 2) if t <= max(horizons) else None
    conf = "medium" if (n >= 8 and r2 >= 0.8) else "low"
    return {"method": "baseline", "horizons": hz, "hours_until_full": hours_full, "confidence": conf,
            "error_margin": None, "model_version": "baseline-linear-v1",
            "note": f"Linear extrapolation of {rate:.2f} pts/h from {n} readings since last collection (R2={r2:.2f}). Not a trained model."}
