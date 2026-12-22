import hmac
import os
import pandas as pd
from flask import Blueprint, current_app, jsonify, request
from ..models import store
from ..services import predictor, routing
from ..training import trainer

bp = Blueprint("api", __name__)
_last = {}  # bin_id -> last prediction (convenience cache for GET /predictions/<id>)


@bp.before_request
def require_key():
    if request.endpoint == "api.health":
        return None
    expected = os.environ.get("AI_SERVICE_KEY", "")
    given = request.headers.get("X-AI-Key", "")
    if not expected or not hmac.compare_digest(expected, given):
        return jsonify(error="unauthorized"), 401


@bp.get("/health")
def health():
    return jsonify(status="ok")


@bp.post("/predict")
def predict():
    body = request.get_json(silent=True) or {}
    bins = body.get("bins")
    if not isinstance(bins, list) or not bins:
        return jsonify(error="'bins' must be a non-empty list"), 400
    now = pd.Timestamp(body["now"]) if body.get("now") else pd.Timestamp.now(tz="UTC")
    if now.tzinfo is None:
        now = now.tz_localize("UTC")
    out = []
    for item in bins:
        if "bin_id" not in item or "current_level" not in item:
            return jsonify(error="each bin needs bin_id and current_level"), 400
        p = predictor.predict_bin(item, now)
        _last[p["bin_id"]] = p
        out.append(p)
    _, meta = store.load()
    return jsonify(predictions=out, model=meta if meta else {"trained": False})


@bp.get("/predictions/<int:bin_id>")
def last_prediction(bin_id):
    if bin_id not in _last:
        return jsonify(error="no prediction cached for this bin; POST /predict first"), 404
    return jsonify(_last[bin_id])


@bp.post("/train")
def train():
    body = request.get_json(silent=True) or {}
    readings = body.get("readings")
    if not isinstance(readings, list):
        return jsonify(error="'readings' list required: [{bin_id,t,level,simulated?}]"), 400
    result = trainer.train(readings, bool(body.get("include_simulated", False)), int(body.get("min_samples", 300)))
    return jsonify(result), 200


@bp.get("/model/status")
def model_status():
    _, meta = store.load()
    if not meta:
        return jsonify(trained=False, message="No trained model. Predictions use the labelled baseline.")
    return jsonify(meta)


@bp.post("/route")
def route():
    """Optional OR-Tools solve. 501 when OR-Tools is not installed (the backend then uses its heuristic)."""
    if not routing.available():
        return jsonify(error="OR-Tools is not installed on the AI service", hint="pip install -r requirements-ortools.txt"), 501
    b = request.get_json(silent=True) or {}
    depot, bins, vehicles = b.get("depot"), b.get("bins"), b.get("vehicles")
    ok_pt = lambda p: isinstance(p, dict) and isinstance(p.get("lat"), (int, float)) and isinstance(p.get("lng"), (int, float))
    if not ok_pt(depot) or not isinstance(bins, list) or not bins or not isinstance(vehicles, list) or not vehicles \
            or not all(ok_pt(x) and "id" in x for x in bins) or not all("id" in v and v.get("capacity_liters", 0) > 0 for v in vehicles):
        return jsonify(error="depot{lat,lng}, bins[{id,lat,lng,load,priority}] and vehicles[{id,capacity_liters}] are required"), 400
    if len(bins) > 300:
        return jsonify(error="too many bins for one solve (max 300)"), 400
    return jsonify(routing.solve(depot, bins, vehicles, float(b.get("road_factor", 1.3)), int(b.get("time_limit_s", 5))))
