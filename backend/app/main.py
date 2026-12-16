from pathlib import Path
import json
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

APP_DIR = Path(__file__).resolve().parent
DATA_FILE = APP_DIR.parent / "data" / "jhansi_roads.geojson"

app = FastAPI(
    title="ATLAS — Jhansi Urban Intelligence API",
    version="0.1.0",
    description="Day 1 foundation API for the ATLAS Jhansi digital twin.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

CITY = {
    "name": "Jhansi",
    "state": "Uttar Pradesh",
    "country": "India",
    "center": {"lat": 25.4484, "lon": 78.5685},
    "study_area": "Initial 3 km road-network radius around the city center",
}


@app.get("/")
def root():
    return {
        "name": "ATLAS — Jhansi Urban Intelligence API",
        "status": "running",
        "version": "0.1.0",
        "docs": "/docs",
    }


@app.get("/health")
def health():
    return {"status": "healthy", "service": "atlas-api"}


@app.get("/api/city")
def get_city():
    return CITY


@app.get("/api/city/roads")
def get_roads():
    if not DATA_FILE.exists():
        raise HTTPException(
            status_code=404,
            detail=(
                "Road GeoJSON not found. Run "
                "`python scripts/download_roads.py` from the backend directory."
            ),
        )
    return JSONResponse(content=json.loads(DATA_FILE.read_text(encoding="utf-8")))
