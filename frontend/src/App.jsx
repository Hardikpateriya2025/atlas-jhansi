import { useCallback, useEffect, useMemo, useState } from "react";
import L from "leaflet";
import {
  MapContainer,
  TileLayer,
  CircleMarker,
  Popup,
  GeoJSON,
  ZoomControl,
  useMap
} from "react-leaflet";
import "leaflet/dist/leaflet.css";

const CITY_API = "http://127.0.0.1:8000";
const TRAFFIC_API = "http://127.0.0.1:8001";
const JHANSI = [25.4484, 78.5685];

function FitRoadBounds({ data }) {
  const map = useMap();

  useEffect(() => {
    if (!data?.features?.length) return;
    const bounds = L.geoJSON(data).getBounds();
    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [28, 28], maxZoom: 14, animate: false });
    }
  }, [data, map]);

  return null;
}

function MapZoomWatcher({ onZoomChange }) {
  const map = useMap();

  useEffect(() => {
    const updateZoom = () => onZoomChange(map.getZoom());
    map.on("zoomend", updateZoom);
    updateZoom();
    return () => map.off("zoomend", updateZoom);
  }, [map, onZoomChange]);

  return null;
}

function MapInteractionController() {
  const map = useMap();

  useEffect(() => {
    map.dragging.enable();
    map.scrollWheelZoom.disable();
    map.doubleClickZoom.disable();
    map.boxZoom.disable();
    map.keyboard.enable();
  }, [map]);

  return null;
}

function highwayType(properties = {}) {
  const raw = properties.highway;
  return typeof raw === "string"
    ? raw
    : Array.isArray(raw)
      ? raw[0]
      : "unclassified";
}

function roadClass(type) {
  if (["motorway", "motorway_link", "trunk", "trunk_link", "primary", "primary_link"].includes(type)) {
    return "major";
  }
  if (["secondary", "secondary_link", "tertiary", "tertiary_link"].includes(type)) {
    return "collector";
  }
  return "local";
}

function trafficStatus(feature) {
  return String(feature?.properties?.atlas_traffic?.traffic_status || "UNKNOWN").toUpperCase();
}

function roadStyle(feature, trafficMode) {
  if (trafficMode) {
    const status = trafficStatus(feature);
    const colors = {
      LOW: "#65cbb7",
      MODERATE: "#e4bd68",
      HIGH: "#e58a55",
      SEVERE: "#e16e78",
      UNKNOWN: "#8295a9"
    };
    return {
      color: colors[status] || colors.UNKNOWN,
      weight: status === "SEVERE" ? 3.0 : status === "HIGH" ? 2.5 : status === "MODERATE" ? 1.8 : 1.15,
      opacity: status === "LOW" ? 0.62 : 0.96
    };
  }

  const kind = roadClass(highwayType(feature?.properties));
  if (kind === "major") return { color: "#e7b66d", weight: 2.1, opacity: 0.95 };
  if (kind === "collector") return { color: "#65b8ad", weight: 1.35, opacity: 0.82 };
  return { color: "#8295a9", weight: 0.75, opacity: 0.55 };
}

function escapeHTML(value) {
  return String(value ?? "—").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  }[char]));
}

function formatNumber(value, digits = 1) {
  const number = Number(value);
  return Number.isFinite(number) ? number.toFixed(digits) : "—";
}

function getTraffic(feature) {
  return feature?.properties?.atlas_traffic || {};
}

function StatCard({ label, value, note, accent = "" }) {
  return (
    <article className={`metric-card ${accent}`}>
      <span className="metric-label">{label}</span>
      <strong>{value}</strong>
      <span className="metric-note">{note}</span>
    </article>
  );
}

function RoadPopup({ feature }) {
  const traffic = getTraffic(feature);
  const props = feature?.properties || {};
  return (
    <div className="road-popup">
      <strong>{props.name || "Unnamed mapped road"}</strong>
      <span>{highwayType(props).replaceAll("_", " ")} · {traffic.traffic_status || "No simulation data"}</span>
      <div>Demand: {formatNumber(traffic.demand_vehicles_per_hour, 0)} vehicles/hour</div>
      <div>Capacity: {formatNumber(traffic.capacity_vehicles_per_hour, 0)} vehicles/hour</div>
      <div>Estimated speed: {formatNumber(traffic.estimated_speed_kph)} km/h</div>
      <div>Congestion ratio: {formatNumber(traffic.congestion_ratio, 2)}</div>
      <small>Modelled values · not live traffic measurements</small>
    </div>
  );
}

function makeRoadPopup(feature) {
  const traffic = getTraffic(feature);
  const props = feature?.properties || {};
  const name = escapeHTML(props.name || "Unnamed mapped road");
  const type = escapeHTML(highwayType(props).replaceAll("_", " "));
  const status = escapeHTML(traffic.traffic_status || "No simulation data");
  return `
    <div class="road-popup">
      <strong>${name}</strong>
      <span>${type} · ${status}</span>
      <div>Demand: ${formatNumber(traffic.demand_vehicles_per_hour, 0)} vehicles/hour</div>
      <div>Capacity: ${formatNumber(traffic.capacity_vehicles_per_hour, 0)} vehicles/hour</div>
      <div>Estimated speed: ${formatNumber(traffic.estimated_speed_kph)} km/h</div>
      <div>Congestion ratio: ${formatNumber(traffic.congestion_ratio, 2)}</div>
      <small>Modelled values · not live traffic measurements</small>
    </div>`;
}

function StatChange({ label, baseline, scenario }) {
  const before = Number(baseline);
  const after = Number(scenario);
  const change = Number.isFinite(before) && Number.isFinite(after) ? after - before : null;
  return (
    <div className="comparison-row">
      <span>{label}</span>
      <b>{scenario ?? "—"}</b>
      <small>
        Baseline {baseline ?? "—"}
        {change !== null ? ` · change ${change > 0 ? "+" : ""}${formatNumber(change, 2)}` : ""}
      </small>
    </div>
  );
}

export default function App() {
  const [apiStatus, setApiStatus] = useState("checking");
  const [trafficStatusValue, setTrafficStatusValue] = useState("checking");
  const [city, setCity] = useState(null);
  const [roads, setRoads] = useState(null);
  const [trafficRoads, setTrafficRoads] = useState(null);
  const [baselineSummary, setBaselineSummary] = useState(null);
  const [scenarioSummary, setScenarioSummary] = useState(null);
  const [demandIncrease, setDemandIncrease] = useState(20);
  const [error, setError] = useState("");
  const [trafficError, setTrafficError] = useState("");
  const [showRoads, setShowRoads] = useState(true);
  const [showCenter, setShowCenter] = useState(true);
  const [trafficMode, setTrafficMode] = useState(true);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [selectedRoad, setSelectedRoad] = useState(null);

  const loadCityData = useCallback(async () => {
    setError("");
    setApiStatus("checking");
    try {
      const [healthResponse, cityResponse] = await Promise.all([
        fetch(`${CITY_API}/health`),
        fetch(`${CITY_API}/api/city`)
      ]);
      if (!healthResponse.ok || !cityResponse.ok) {
        throw new Error("The geospatial API returned an error.");
      }
      const cityData = await cityResponse.json();
      setCity(cityData);

      const roadsResponse = await fetch(`${CITY_API}/api/city/roads`);
      if (!roadsResponse.ok) throw new Error("Road GeoJSON could not be loaded.");
      const data = await roadsResponse.json();
      if (data.type !== "FeatureCollection" || !Array.isArray(data.features)) {
        throw new Error("Invalid GeoJSON FeatureCollection.");
      }
      setRoads(data);
      setApiStatus("online");
      setLastUpdated(new Date());
    } catch (err) {
      setApiStatus("offline");
      setError(err.message || "Could not connect to geospatial backend.");
    }
  }, []);

  const loadTrafficData = useCallback(async (increase) => {
    setTrafficError("");
    setTrafficStatusValue("checking");
    const multiplier = 1 + Number(increase) / 100;
    try {
      const [healthResponse, roadsResponse, baselineResponse, scenarioResponse] = await Promise.all([
        fetch(`${TRAFFIC_API}/health`),
        fetch(`${TRAFFIC_API}/api/traffic/roads?multiplier=${multiplier.toFixed(2)}`),
        fetch(`${TRAFFIC_API}/api/traffic/summary?multiplier=1.0`),
        fetch(`${TRAFFIC_API}/api/traffic/scenario?increase_percent=${Number(increase)}`)
      ]);

      if (!healthResponse.ok || !roadsResponse.ok || !baselineResponse.ok || !scenarioResponse.ok) {
        throw new Error("The traffic engine returned an error.");
      }

      const [health, roadData, baseline, scenario] = await Promise.all([
        healthResponse.json(),
        roadsResponse.json(),
        baselineResponse.json(),
        scenarioResponse.json()
      ]);

      if (!health.dataset_loaded) throw new Error("Traffic engine is online, but its road dataset is not loaded.");
      if (roadData.type !== "FeatureCollection" || !Array.isArray(roadData.features)) {
        throw new Error("Traffic engine returned invalid road GeoJSON.");
      }

      setTrafficRoads(roadData);
      setBaselineSummary(baseline);
      setScenarioSummary(scenario);
      setTrafficStatusValue("online");
    } catch (err) {
      setTrafficStatusValue("offline");
      setTrafficError(err.message || "Could not connect to traffic engine.");
      setTrafficRoads(null);
      setBaselineSummary(null);
      setScenarioSummary(null);
    }
  }, []);

  useEffect(() => {
    loadCityData();
  }, [loadCityData]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      loadTrafficData(demandIncrease);
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [demandIncrease, loadTrafficData]);

  const displayedRoads = trafficMode && trafficRoads ? trafficRoads : roads;

  // Keep every mapped road available at every zoom level. Visual hierarchy,
  // rather than hiding road classes, keeps the city view readable.
  const visibleRoads = displayedRoads;
  const roadVisibilityLabel = `${visibleRoads?.features?.length?.toLocaleString("en-IN") || "0"} ROADS VISIBLE`;

  const stats = useMemo(() => {
    const counts = { major: 0, collector: 0, local: 0 };
    let lengthMeters = 0;
    let hasLength = false;
    for (const feature of roads?.features ?? []) {
      counts[roadClass(highwayType(feature.properties))] += 1;
      const length = Number(feature.properties?.length);
      if (Number.isFinite(length) && length > 0) {
        lengthMeters += length;
        hasLength = true;
      }
    }
    return {
      count: roads?.features?.length ?? 0,
      counts,
      lengthKm: hasLength ? (lengthMeters / 1000).toFixed(1) : null
    };
  }, [roads]);

  const trafficCounts = scenarioSummary?.scenario_result?.status_counts || {};
  const baselineCounts = scenarioSummary?.baseline?.status_counts || {};
  const scenarioRatio = scenarioSummary?.scenario_result?.network_ratio;
  const baselineRatio = scenarioSummary?.baseline?.network_ratio;
  const highOrSevere = scenarioSummary?.scenario_result?.high_or_severe_roads;
  const center = city?.center
    ? [city.center.latitude ?? city.center.lat ?? JHANSI[0], city.center.longitude ?? city.center.lon ?? JHANSI[1]]
    : JHANSI;

  const onEachRoad = useCallback((feature, layer) => {
    layer.bindPopup(makeRoadPopup(feature));
    layer.on("click", () => setSelectedRoad(feature));
  }, []);

  return (
    <main className="atlas-shell">
      <aside className="sidebar">
        <a className="brand" href="#">
          <span className="brand-symbol">A</span>
          <span><b>ATLAS</b><small>URBAN INTELLIGENCE</small></span>
        </a>

        <div className="sidebar-section">
          <span className="section-kicker">STUDY AREA</span>
          <h1>Jhansi</h1>
          <p>Uttar Pradesh · India</p>
          <div className="coordinate">25.4484° N&nbsp;&nbsp; 78.5685° E</div>
        </div>

        <div className="sidebar-section status-section">
          <span className="section-kicker">DATA CONNECTIONS</span>
          <div className="connection-row">
            <i className={`status-light ${apiStatus}`} />
            <span>Geospatial API</span>
            <b>{apiStatus.toUpperCase()}</b>
          </div>
          <div className="connection-row">
            <i className={`status-light ${trafficStatusValue}`} />
            <span>Traffic engine</span>
            <b>{trafficStatusValue.toUpperCase()}</b>
          </div>
          <div className="connection-row">
            <i className={`status-light ${roads ? "online" : "waiting"}`} />
            <span>OSM road geometry</span>
            <b>{roads ? "LOADED" : "WAITING"}</b>
          </div>
        </div>

        <nav className="nav-section">
          <span className="section-kicker">INTELLIGENCE MODULES</span>
          <div className="nav-item selected"><span className="nav-index">01</span><span>Geospatial overview</span><i /></div>
          <div className="nav-item active-module"><span className="nav-index">02</span><span>Mobility & traffic</span><em>ACTIVE</em></div>
          <div className="nav-item"><span className="nav-index">03</span><span>Water & drainage</span><em>PLANNED</em></div>
          <div className="nav-item"><span className="nav-index">04</span><span>Energy & environment</span><em>PLANNED</em></div>
          <div className="nav-item"><span className="nav-index">05</span><span>Scenario laboratory</span><em>BUILDING</em></div>
        </nav>

        <div className="sidebar-bottom">
          <span className="local-dot" /> LOCAL RESEARCH PROTOTYPE
          <small>ATLAS · TRAFFIC MODULE</small>
        </div>
      </aside>

      <section className="workspace">
        <header className="page-header">
          <div>
            <div className="breadcrumb">ATLAS <span>/</span> JHANSI <span>/</span> MOBILITY</div>
            <h2>Urban mobility intelligence</h2>
            <p className="page-subtitle">Explore mapped roads and test synthetic traffic-demand scenarios.</p>
          </div>
          <div className="header-actions">
            <span className="environment-pill"><i /> LOCAL ENVIRONMENT</span>
            <button className="refresh-button" onClick={() => { loadCityData(); loadTrafficData(demandIncrease); }} disabled={apiStatus === "checking" || trafficStatusValue === "checking"}>
              ↻ <span>Refresh data</span>
            </button>
          </div>
        </header>

        <section className="metrics-grid">
          <StatCard label="MAPPED ROAD FEATURES" value={roads ? stats.count.toLocaleString("en-IN") : "—"} note="OpenStreetMap road geometry" accent="teal" />
          <StatCard label="NETWORK DEMAND / CAPACITY" value={scenarioRatio != null ? formatNumber(scenarioRatio, 3) : "—"} note="Scenario network ratio · simulated" />
          <StatCard label="HIGH / SEVERE ROADS" value={highOrSevere != null ? Number(highOrSevere).toLocaleString("en-IN") : "—"} note="Under selected demand scenario" accent="amber" />
          <StatCard label="TRAFFIC ENGINE" value={trafficStatusValue === "online" ? "READY" : trafficStatusValue.toUpperCase()} note="Synthetic screening model" accent="teal" />
        </section>

        <section className="traffic-control-panel">
          <div className="traffic-control-copy">
            <span className="section-kicker">SCENARIO CONTROL</span>
            <h3>Increase synthetic traffic demand</h3>
            <p>Adjust the demand multiplier and observe how modelled road stress changes across the mapped network.</p>
          </div>
          <div className="slider-area">
            <div className="slider-label"><span>Baseline demand</span><strong>+{demandIncrease}%</strong></div>
            <input aria-label="Traffic demand increase" type="range" min="0" max="100" step="5" value={demandIncrease} onChange={event => setDemandIncrease(Number(event.target.value))} />
            <div className="slider-ticks"><span>0%</span><span>+50%</span><span>+100%</span></div>
          </div>
          <div className="scenario-chip"><span>ACTIVE SCENARIO</span><b>{(1 + demandIncrease / 100).toFixed(2)}×</b><small>synthetic demand</small></div>
        </section>

        <section className="map-layout">
          <article className="map-panel">
            <div className="panel-heading">
              <div>
                <span className="section-kicker">GEOSPATIAL EXPLORER</span>
                <h3>Jhansi · simulated traffic stress</h3>
                <p>Road colour represents modelled demand relative to assumed capacity.</p>
              </div>
              <div className="map-tools">
                <button className={showRoads ? "layer-button active" : "layer-button"} onClick={() => setShowRoads(value => !value)}><i className="layer-line" /> Roads</button>
                <button className={showCenter ? "layer-button active" : "layer-button"} onClick={() => setShowCenter(value => !value)}><i className="layer-point" /> Centre</button>
                <button className={trafficMode ? "layer-button active" : "layer-button"} onClick={() => setTrafficMode(value => !value)}><i className="layer-traffic" /> Traffic</button>
              </div>
            </div>

            <div className="map-frame">
              <MapContainer
                center={center}
                zoom={13}
                scrollWheelZoom={false}
                doubleClickZoom={false}
                dragging={true}
                zoomControl={false}
                className="atlas-map"
              >
                <MapInteractionController />
                <ZoomControl position="bottomright" />
                <TileLayer
                  attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                  url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
                  maxZoom={19}
                />
                {roads && <FitRoadBounds data={roads} />}
                {visibleRoads && showRoads && (
                  <GeoJSON
                    key={`${trafficMode && trafficRoads ? "traffic" : "base"}-${demandIncrease}`}
                    data={visibleRoads}
                    style={feature => roadStyle(feature, trafficMode && Boolean(trafficRoads))}
                    onEachFeature={onEachRoad}
                    bubblingMouseEvents={true}
                  />
                )}
                {showCenter && (
                  <CircleMarker center={JHANSI} radius={7} pathOptions={{ color: "#f4d5a1", weight: 2, fillColor: "#d69a4b", fillOpacity: 1 }}>
                    <Popup><strong>ATLAS study centre</strong><br />Jhansi, Uttar Pradesh</Popup>
                  </CircleMarker>
                )}
              </MapContainer>
              <div className="map-status"><i />{trafficRoads ? `${trafficRoads.features.length.toLocaleString("en-IN")} ROADS · SIMULATED` : "WAITING FOR TRAFFIC DATA"}</div>
              <div className="map-zoom-hint">{roadVisibilityLabel} · DRAG TO PAN · USE + / − TO ZOOM</div>
              <div className="map-scale-note">BASEMAP: OPENSTREETMAP · MODEL: SYNTHETIC</div>
            </div>

            <div className="map-legend traffic-legend">
              <span><i className="legend-low" /> Low</span>
              <span><i className="legend-moderate" /> Moderate</span>
              <span><i className="legend-high" /> High</span>
              <span><i className="legend-severe" /> Severe</span>
              <span><i className="legend-center" /> Study centre</span>
            </div>
          </article>

          <aside className="insight-column">
            <article className="insight-panel">
              <span className="section-kicker">SCENARIO COMPARISON</span>
              <h3>Network response</h3>
              <p className="panel-description">Baseline compared with the selected synthetic demand increase.</p>
              <StatChange label="Network ratio" baseline={baselineRatio != null ? formatNumber(baselineRatio, 3) : "—"} scenario={scenarioRatio != null ? formatNumber(scenarioRatio, 3) : "—"} />
              <StatChange label="High / severe roads" baseline={scenarioSummary?.baseline?.high_or_severe_roads ?? "—"} scenario={highOrSevere ?? "—"} />
              <div className="status-breakdown">
                <div className="status-breakdown-heading"><b>Scenario road classes</b><small>ROAD FEATURES</small></div>
                {["LOW", "MODERATE", "HIGH", "SEVERE"].map(status => (
                  <div className="status-count-row" key={status}>
                    <span className={`status-dot ${status.toLowerCase()}`} />
                    <span>{status}</span>
                    <b>{trafficCounts[status] != null ? Number(trafficCounts[status]).toLocaleString("en-IN") : "—"}</b>
                  </div>
                ))}
              </div>
            </article>

            <article className="insight-panel integrity-panel">
              <span className="section-kicker">MODEL TRANSPARENCY</span>
              <h3>How to interpret this</h3>
              <div className="integrity-item"><i className="integrity-mapped" /><div><b>Mapped geography</b><span>Road geometry sourced from OpenStreetMap.</span></div></div>
              <div className="integrity-item"><i className="integrity-missing" /><div><b>Synthetic demand</b><span>Traffic demand is generated by a prototype heuristic, not measured traffic counts.</span></div></div>
              <div className="integrity-item"><i className="integrity-planned" /><div><b>Approximate capacity</b><span>Road capacities and speeds are assumed by road class; results are not calibrated forecasts.</span></div></div>
            </article>

            <article className="source-panel">
              <span className="section-kicker">SELECTED ROAD</span>
              {selectedRoad ? (
                <div className="selected-road-details">
                  <b>{selectedRoad.properties?.name || "Unnamed mapped road"}</b>
                  <small>{highwayType(selectedRoad.properties).replaceAll("_", " ")}</small>
                  <div>Status <strong>{getTraffic(selectedRoad).traffic_status || "—"}</strong></div>
                  <div>Demand <strong>{formatNumber(getTraffic(selectedRoad).demand_vehicles_per_hour, 0)} veh/hr</strong></div>
                  <div>Capacity <strong>{formatNumber(getTraffic(selectedRoad).capacity_vehicles_per_hour, 0)} veh/hr</strong></div>
                  <div>Speed <strong>{formatNumber(getTraffic(selectedRoad).estimated_speed_kph)} km/h</strong></div>
                </div>
              ) : (
                <p className="panel-description selected-road-hint">Select a road on the map to inspect its modelled demand, capacity and estimated speed.</p>
              )}
              {trafficError && <p className="error-message">{trafficError}</p>}
              {error && <p className="error-message">{error}</p>}
              {lastUpdated && <small className="updated-at">Geospatial data loaded {lastUpdated.toLocaleTimeString()}</small>}
            </article>
          </aside>
        </section>

        <footer className="page-footer">
          <span>ATLAS FOUNDATION · JHANSI URBAN DIGITAL TWIN</span>
          <span>Traffic outputs are simulated screening estimates, not live operational data. © OpenStreetMap contributors.</span>
        </footer>
      </section>
    </main>
  );
}
