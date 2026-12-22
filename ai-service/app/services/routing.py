"""Optional OR-Tools vehicle-routing solver (capacitated, priority-weighted).

Install with:  pip install -r requirements-ortools.txt
If OR-Tools is not installed the /route endpoint answers 501 and the backend automatically falls back to its built-in
heuristic, so nothing breaks. Distances are haversine x road_factor (estimates, not road routing).
"""
import math


def available() -> bool:
    try:
        import ortools  # noqa: F401
        return True
    except ImportError:
        return False


def _km(a, b, road_factor):
    r = 6371.0
    p1, p2 = math.radians(a["lat"]), math.radians(b["lat"])
    dlat, dlng = p2 - p1, math.radians(b["lng"] - a["lng"])
    h = math.sin(dlat / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dlng / 2) ** 2
    return 2 * r * math.asin(math.sqrt(h)) * road_factor


def solve(depot: dict, bins: list, vehicles: list, road_factor: float = 1.3, time_limit_s: int = 5) -> dict:
    from ortools.constraint_solver import pywrapcp, routing_enums_pb2

    pts = [depot] + bins
    dist = [[int(_km(a, b, road_factor) * 1000) for b in pts] for a in pts]  # metres
    mgr = pywrapcp.RoutingIndexManager(len(pts), len(vehicles), 0)
    model = pywrapcp.RoutingModel(mgr)

    def d_cb(i, j):
        return dist[mgr.IndexToNode(i)][mgr.IndexToNode(j)]
    transit = model.RegisterTransitCallback(d_cb)
    model.SetArcCostEvaluatorOfAllVehicles(transit)

    loads = [0] + [max(0, int(b.get("load", 0))) for b in bins]
    demand = model.RegisterUnaryTransitCallback(lambda i: loads[mgr.IndexToNode(i)])
    model.AddDimensionWithVehicleCapacity(demand, 0, [int(v["capacity_liters"]) for v in vehicles], True, "Capacity")

    # Dropping a bin costs far more than any detour, and urgent bins cost more to drop, so if capacity is short
    # the least urgent bins are the ones left out.
    for k, b in enumerate(bins, start=1):
        model.AddDisjunction([mgr.NodeToIndex(k)], 10_000_000 + int(float(b.get("priority", 0)) * 50_000))

    p = pywrapcp.DefaultRoutingSearchParameters()
    p.first_solution_strategy = routing_enums_pb2.FirstSolutionStrategy.PATH_CHEAPEST_ARC
    p.local_search_metaheuristic = routing_enums_pb2.LocalSearchMetaheuristic.GUIDED_LOCAL_SEARCH
    p.time_limit.seconds = int(time_limit_s)
    sol = model.SolveWithParameters(p)
    if sol is None:
        return {"engine": "ortools", "routes": [], "unassigned": [b["id"] for b in bins]}

    routes, visited = [], set()
    for vi, v in enumerate(vehicles):
        idx, stops, metres = model.Start(vi), [], 0
        while not model.IsEnd(idx):
            nxt = sol.Value(model.NextVar(idx))
            metres += d_cb(idx, nxt)
            node = mgr.IndexToNode(nxt)
            if not model.IsEnd(nxt) and node != 0:
                stops.append(bins[node - 1]["id"]); visited.add(node)
            idx = nxt
        if stops:
            routes.append({"vehicle_id": v["id"], "stops": stops, "distance_km": round(metres / 1000.0, 2)})
    return {"engine": "ortools", "routes": routes, "unassigned": [b["id"] for k, b in enumerate(bins, start=1) if k not in visited]}
