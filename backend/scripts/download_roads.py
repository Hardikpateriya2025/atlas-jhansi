"""Download a compact drivable road network around Jhansi from OpenStreetMap."""

from pathlib import Path
import osmnx as ox

CENTER_POINT = (25.4484, 78.5685)  # latitude, longitude
NETWORK_RADIUS_METERS = 3000

BACKEND_DIR = Path(__file__).resolve().parents[1]
DATA_DIR = BACKEND_DIR / "data"
OUTPUT_FILE = DATA_DIR / "jhansi_roads.geojson"


def main() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)

    # Be a responsible OSM data consumer: one bounded download, saved locally.
    ox.settings.use_cache = True
    ox.settings.log_console = True
    ox.settings.requests_timeout = 180

    print("Downloading Jhansi drivable road network from OpenStreetMap...")
    graph = ox.graph_from_point(
        CENTER_POINT,
        dist=NETWORK_RADIUS_METERS,
        network_type="drive",
        simplify=True,
    )

    nodes, edges = ox.graph_to_gdfs(graph)
    if edges.empty:
        raise RuntimeError("OpenStreetMap returned no road edges for this area.")

    edges = edges.to_crs("EPSG:4326")
    edges.to_file(OUTPUT_FILE, driver="GeoJSON")

    print(f"Saved {len(edges)} road segments to: {OUTPUT_FILE}")
    print(f"Downloaded {len(nodes)} intersections/nodes.")
    print("Note: this is mapped road geometry, not live traffic information.")


if __name__ == "__main__":
    main()
