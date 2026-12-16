# ATLAS — Jhansi Urban Intelligence Digital Twin

Day 1 foundation: FastAPI backend, React + Vite frontend, interactive Jhansi map,
and an OpenStreetMap road-network import pipeline.

## Requirements
- macOS on Apple Silicon
- Python 3.11 or 3.12 recommended
- Node.js 20+ and npm
- Internet connection for OpenStreetMap data and map tiles

## 1. Backend setup

From the project root:

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

Check:
- http://127.0.0.1:8000/health
- http://127.0.0.1:8000/docs

## 2. Download Jhansi roads

Open a second terminal from the project root:

```bash
cd backend
source .venv/bin/activate
python scripts/download_roads.py
```

The script writes `backend/data/jhansi_roads.geojson`. It uses OSMnx to
download drivable road-network data for the configured Jhansi study area.
The first download can take a few minutes. Respect OpenStreetMap's usage
policies; do not repeatedly run large downloads.

Then refresh the frontend map. The road layer is loaded from the backend.

## 3. Frontend setup

Open a third terminal from the project root:

```bash
cd frontend
npm install
npm run dev
```

Open the local URL printed by Vite, usually http://localhost:5173.

## 4. What Day 1 delivers

- Health endpoint
- City metadata endpoint
- Road-network GeoJSON endpoint
- Jhansi map with a study-area marker
- Optional downloaded road network rendered on the map
- Frontend/backend status indicator

## Important data note

OpenStreetMap roads are real mapped geographic features, not live traffic data.
The Day 1 map does not claim to show live vehicle counts, congestion, utility
networks, flood levels, or measured pollution. Those will be separate modules
with clearly labelled observed, estimated, and simulated data.

## Study area

Initial center: Jhansi, Uttar Pradesh, India (approximately 25.4484° N,
78.5685° E). The initial road download uses a compact 3 km network radius.
Adjust `CENTER_POINT` and `NETWORK_RADIUS_METERS` in
`backend/scripts/download_roads.py` when needed.

## Troubleshooting

- If `pip install osmnx` fails, confirm Python 3.11/3.12 and retry in a fresh
  virtual environment.
- If road download times out, retry later or reduce `NETWORK_RADIUS_METERS`.
- If the map is blank, check internet access and browser console errors.
- If the frontend cannot reach the API, confirm FastAPI is running on port 8000.
