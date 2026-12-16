
import hashlib
import json
import math
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware

app = FastAPI(
    title="ATLAS Traffic Intelligence Engine",
    description="Experimental, synthetic traffic modelling for Jhansi.",
    version="0.1.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

DATA_FILE = Path(__file__).resolve().parent.parent / "data" / "jhansi_roads.geojson"

ROAD_CLASSES = {
    "motorway": {"capacity": 1800, "speed": 80, "demand": 850},
    "trunk": {"capacity": 1500, "speed": 65, "demand": 700},
    "primary": {"capacity": 1200, "speed": 45, "demand": 550},
    "secondary": {"capacity": 900, "speed": 35, "demand": 400},
    "tertiary": {"capacity": 650, "speed": 30, "demand": 280},
    "residential": {"capacity": 450, "speed": 25, "demand": 180},
    "unclassified": {"capacity": 400, "speed": 25, "demand": 150},
    "service": {"capacity": 250, "speed": 15, "demand": 70},
}

FEATURES: list[dict[str, Any]] = []


def load_roads():
    global FEATURES

    if not DATA_FILE.exists():
        raise FileNotFoundError(f"Road dataset not found: {DATA_FILE}")

    with DATA_FILE.open("r", encoding="utf-8") as file:
        collection = json.load(file)

    FEATURES = collection.get("features", [])

    if not FEATURES:
        raise ValueError("The GeoJSON dataset contains no road features.")

    return len(FEATURES)


def get_road_class(properties):
    highway = properties.get("highway", "unclassified")

    if isinstance(highway, list):
        highway = highway[0] if highway else "unclassified"

    highway = str(highway).lower()
    return highway if highway in ROAD_CLASSES else "unclassified"


def stable_factor(properties):
    identifier = str(
        properties.get("osmid")
        or properties.get("id")
        or properties.get("name")
        or "unknown-road"
    )

    digest = hashlib.sha256(identifier.encode("utf-8")).hexdigest()
    return int(digest[:8], 16) / 0xFFFFFFFF


def estimate_lanes(properties, road_class):
    lanes = properties.get("lanes")

    if isinstance(lanes, list):
        lanes = lanes[0] if lanes else None

    try:
        return max(1, min(6, int(str(lanes).split(";")[0])))
    except (ValueError, TypeError):
        return {
            "motorway": 4,
            "trunk": 2,
            "primary": 2,
            "secondary": 2,
            "tertiary": 1,
            "residential": 1,
            "unclassified": 1,
            "service": 1,
        }.get(road_class, 1)


def model_road(feature, traffic_multiplier=1.0):
    properties = feature.get("properties", {})
    road_class = get_road_class(properties)
    defaults = ROAD_CLASSES[road_class]

    lanes = estimate_lanes(properties, road_class)
    factor = stable_factor(properties)

    # Synthetic demand proxy. This is not measured vehicle traffic.
    demand = defaults["demand"] * (0.65 + factor * 0.70)
    demand *= traffic_multiplier

    capacity = defaults["capacity"] * lanes
    congestion_ratio = demand / capacity if capacity else 0

    if congestion_ratio < 0.35:
        status = "LOW"
    elif congestion_ratio < 0.65:
        status = "MODERATE"
    elif congestion_ratio < 0.90:
        status = "HIGH"
    else:
        status = "SEVERE"

    # Approximate speed reduction as demand approaches capacity.
    speed_factor = max(0.25, 1 - 0.65 * min(congestion_ratio, 1.5))
    estimated_speed = defaults["speed"] * speed_factor

    length_m = properties.get("length", 0)

    try:
        length_m = max(0, float(length_m))
    except (ValueError, TypeError):
        length_m = 0

    free_flow_time = (
        (length_m / 1000) / defaults["speed"] * 60
        if defaults["speed"] > 0 else 0
    )

    estimated_time = (
        (length_m / 1000) / estimated_speed * 60
        if estimated_speed > 0 else 0
    )

    return {
        "road_class": road_class,
        "lanes_assumed_or_mapped": lanes,
        "length_m": round(length_m, 2),
        "simulated_demand_vehicles_per_hour": round(demand, 1),
        "estimated_capacity_vehicles_per_hour": round(capacity, 1),
        "congestion_ratio": round(congestion_ratio, 3),
        "congestion_percent": round(congestion_ratio * 100, 1),
        "traffic_status": status,
        "assumed_free_flow_speed_kmh": defaults["speed"],
        "estimated_speed_kmh": round(estimated_speed, 1),
        "estimated_travel_time_minutes": round(estimated_time, 2),
        "free_flow_time_minutes": round(free_flow_time, 2),
        "data_type": "SIMULATED",
    }


def calculate_results(multiplier=1.0):
    if not FEATURES:
        load_roads()

    results = []
    total_demand = 0
    total_capacity = 0
    total_length = 0
    status_counts = {
        "LOW": 0,
        "MODERATE": 0,
        "HIGH": 0,
        "SEVERE": 0,
    }

    for feature in FEATURES:
        model = model_road(feature, multiplier)
        results.append((feature, model))

        total_demand += model["simulated_demand_vehicles_per_hour"]
        total_capacity += model["estimated_capacity_vehicles_per_hour"]
        total_length += model["length_m"]
        status_counts[model["traffic_status"]] += 1

    network_ratio = total_demand / total_capacity if total_capacity else 0

    return {
        "road_count": len(results),
        "total_road_length_km": round(total_length / 1000, 2),
        "simulated_network_demand_vehicles_per_hour": round(total_demand, 1),
        "estimated_network_capacity_vehicles_per_hour": round(total_capacity, 1),
        "network_demand_capacity_ratio": round(network_ratio, 3),
        "road_status_counts": status_counts,
        "traffic_multiplier": multiplier,
        "data_type": "SIMULATED",
        "results": results,
    }


@app.on_event("startup")
def startup():
    load_roads()


@app.get("/")
def root():
    return {
        "project": "ATLAS",
        "module": "Mobility and Traffic Intelligence",
        "status": "online",
        "data_type": "SIMULATED",
    }


@app.get("/health")
def health():
    return {
        "status": "healthy",
        "dataset_loaded": bool(FEATURES),
        "road_features": len(FEATURES),
    }


@app.get("/api/traffic/summary")
def traffic_summary(
    multiplier: float = Query(default=1.0, ge=0.5, le=3.0)
):
    data = calculate_results(multiplier)
    data.pop("results")
    return data


@app.get("/api/traffic/roads")
def traffic_roads(
    multiplier: float = Query(default=1.0, ge=0.5, le=3.0)
):
    data = calculate_results(multiplier)

    features = []

    for original, model in data["results"]:
        properties = dict(original.get("properties", {}))
        properties["atlas_traffic"] = model

        features.append({
            "type": "Feature",
            "geometry": original.get("geometry"),
            "properties": properties,
        })

    return {
        "type": "FeatureCollection",
        "metadata": {
            "project": "ATLAS",
            "city": "Jhansi",
            "data_type": "SIMULATED",
            "traffic_multiplier": multiplier,
            "road_count": len(features),
        },
        "features": features,
    }


@app.get("/api/traffic/scenario")
def traffic_scenario(
    increase_percent: float = Query(default=20, ge=0, le=200)
):
    baseline = calculate_results(1.0)
    scenario_multiplier = 1 + increase_percent / 100
    scenario = calculate_results(scenario_multiplier)

    baseline_high = (
        baseline["road_status_counts"]["HIGH"]
        + baseline["road_status_counts"]["SEVERE"]
    )

    scenario_high = (
        scenario["road_status_counts"]["HIGH"]
        + scenario["road_status_counts"]["SEVERE"]
    )

    return {
        "scenario": f"{increase_percent}% increase in synthetic traffic demand",
        "data_type": "SIMULATED",
        "baseline": {
            "network_ratio": baseline["network_demand_capacity_ratio"],
            "high_or_severe_roads": baseline_high,
            "status_counts": baseline["road_status_counts"],
        },
        "scenario_result": {
            "network_ratio": scenario["network_demand_capacity_ratio"],
            "high_or_severe_roads": scenario_high,
            "status_counts": scenario["road_status_counts"],
        },
        "change_in_high_or_severe_roads": scenario_high - baseline_high,
        "assumptions": [
            "Traffic demand is synthetic, not measured.",
            "Road capacities are approximate class-based assumptions.",
            "Lane counts use mapped OSM values where available.",
            "This is a prototype screening model, not a calibrated traffic forecast.",
        ],
    }

