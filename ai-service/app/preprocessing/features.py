"""Feature engineering shared by training and prediction.

Training target: level change over the next `h` hours (delta), so the model learns *rate of filling*
rather than memorising absolute levels. Collection events (sharp drops) are never used as targets.
"""
import numpy as np
import pandas as pd

HORIZONS = [1, 2, 3, 4, 6, 8, 12]
FEATURES = ["level", "rate_1h", "rate_3h", "hour_sin", "hour_cos", "dow", "is_weekend", "horizon"]
DROP_THRESHOLD = 15.0  # a fall of >= 15 points between two readings is treated as a collection


def clean(df: pd.DataFrame) -> pd.DataFrame:
    """Parse times, drop invalid rows, de-duplicate, sort."""
    df = df.copy()
    df["t"] = pd.to_datetime(df["t"], utc=True, errors="coerce")
    df["level"] = pd.to_numeric(df["level"], errors="coerce")
    df = df.dropna(subset=["t", "level"])
    df = df[(df["level"] >= 0) & (df["level"] <= 100)]
    return df.drop_duplicates(subset=["bin_id", "t"]).sort_values(["bin_id", "t"]).reset_index(drop=True)


def _time_feats(t: pd.Series) -> pd.DataFrame:
    h = t.dt.hour + t.dt.minute / 60.0
    return pd.DataFrame({
        "hour_sin": np.sin(2 * np.pi * h / 24), "hour_cos": np.cos(2 * np.pi * h / 24),
        "dow": t.dt.dayofweek, "is_weekend": (t.dt.dayofweek >= 5).astype(int)})


def _rate(series: pd.Series, t: pd.Series, hours: float) -> pd.Series:
    """Points per hour versus the reading ~`hours` ago (NaN when no such reading)."""
    ref = pd.Series(series.values, index=pd.DatetimeIndex(t))
    past = ref.reindex(pd.DatetimeIndex(t - pd.Timedelta(hours=hours)), method="nearest", tolerance=pd.Timedelta(minutes=20)).values
    return pd.Series((series.values - past) / hours, index=series.index)


def build_training_frame(df: pd.DataFrame) -> pd.DataFrame:
    rows = []
    for _, g in clean(df).groupby("bin_id"):
        g = g.reset_index(drop=True)
        base = pd.concat([g[["bin_id", "t", "level"]], _time_feats(g["t"])], axis=1)
        base["rate_1h"] = _rate(g["level"], g["t"], 1)
        base["rate_3h"] = _rate(g["level"], g["t"], 3)
        s = pd.Series(g["level"].values, index=pd.DatetimeIndex(g["t"]))
        # a window with a collection inside is not a valid example of filling
        diffs = g["level"].diff().fillna(0)
        drop_times = g.loc[diffs <= -DROP_THRESHOLD, "t"]
        for h in HORIZONS:
            fut = s.reindex(pd.DatetimeIndex(g["t"] + pd.Timedelta(hours=h)), method="nearest", tolerance=pd.Timedelta(minutes=20)).values
            part = base.copy()
            part["horizon"] = h
            part["target_delta"] = fut - g["level"].values
            if len(drop_times):
                bad = np.zeros(len(g), dtype=bool)
                for dt in drop_times:
                    bad |= ((g["t"] < dt) & (g["t"] + pd.Timedelta(hours=h) >= dt)).values
                part = part[~bad]
            rows.append(part)
    if not rows:
        return pd.DataFrame(columns=["bin_id", "t"] + FEATURES + ["target_delta"])
    out = pd.concat(rows, ignore_index=True).dropna(subset=["rate_1h", "rate_3h", "target_delta"])
    return out.sort_values("t").reset_index(drop=True)


def current_features(readings: list, now: pd.Timestamp, current_level: float):
    """Feature dict for 'right now' from the recent readings of one bin (or None if too little history)."""
    if len(readings) < 4:
        return None
    df = pd.DataFrame(readings).rename(columns={"t": "t", "level": "level"})
    df["bin_id"] = 0
    df = clean(df)
    if len(df) < 4:
        return None
    s = pd.Series(df["level"].values, index=pd.DatetimeIndex(df["t"]))

    def rate(h):
        past = s.reindex([now - pd.Timedelta(hours=h)], method="nearest", tolerance=pd.Timedelta(minutes=30)).values[0]
        return None if np.isnan(past) else (current_level - past) / h
    r1, r3 = rate(1), rate(3)
    if r1 is None or r3 is None:
        return None
    tf = _time_feats(pd.Series([now]))
    return {"level": current_level, "rate_1h": r1, "rate_3h": r3, **{k: float(tf[k].iloc[0]) for k in tf.columns}}
