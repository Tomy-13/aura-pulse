export const layerNames = [
  "earthquakes",
  "weather",
  "imagery",
  "iss",
  "aircraft",
];
export function readObservation(search) {
  const p = new URLSearchParams(search);
  const num = (key, fallback, min, max) => {
    const n = Number(p.get(key));
    return p.has(key) && Number.isFinite(n) && n >= min && n <= max
      ? n
      : fallback;
  };
  const date = (key) =>
    p.get(key) && Number.isFinite(Date.parse(p.get(key))) ? p.get(key) : "";
  return {
    scene: p.get("scene") === "solar" ? "solar" : "earth",
    country: p.get("country") || "",
    layers: (p.get("layers") ?? "earthquakes")
      .split(",")
      .filter((k) => layerNames.includes(k)),
    days: num("days", 30, 1, 30),
    mag:
      !p.has("mag") || p.get("mag") === "all"
        ? "all"
        : num("mag", 4.5, -10, 12),
    from: date("from"),
    to: date("to"),
    flight: /^(SIM-\d{3}|[0-9a-f]{6})$/.test(p.get("flight") || "")
      ? p.get("flight")
      : "",
    event: p.get("event") || "",
    rotating: p.get("rotate") !== "0",
    imageDate: date("imageDate").slice(0, 10),
    lat: num("lat", -30, -90, 90),
    lng: num("lng", -70, -180, 180),
    altitude: num("altitude", 2.3, 0.03, 6),
    siteLat: num("siteLat", -33.45, -90, 90),
    siteLng: num("siteLng", -70.66, -180, 180),
    body: p.get("body") || "Earth",
    // Mapa 3D del sismo seleccionado abierto ("1") o cerrado.
    map: p.get("map") === "1" && p.get("event") ? "1" : "",
    solarDate: date("solarDate") || new Date().toISOString(),
    // Escala del Sistema Solar: real por defecto, didáctica como alternativa.
    scale: p.get("scale") === "didactic" ? "didactic" : "real",
  };
}
export function encodeObservation(s) {
  const p = new URLSearchParams();
  for (const [key, value] of Object.entries(s)) {
    if (key === "rotating") p.set("rotate", value ? "1" : "0");
    else if (key === "layers") p.set(key, value.join(","));
    else if (value !== "") p.set(key, String(value));
  }
  return p.toString();
}
export function countryCamera(feature) {
  const polygons =
    feature.geometry.type === "Polygon"
      ? [feature.geometry.coordinates]
      : feature.geometry.coordinates;
  // Encuadrar el territorio principal. Las islas que cruzan 180° usan longitudes continuas.
  let best;
  for (const [ring] of polygons) {
    let previous = ring[0][0],
      minX = previous,
      maxX = previous,
      minY = 90,
      maxY = -90,
      area = 0;
    for (let i = 0; i < ring.length; i++) {
      const [raw, y] = ring[i];
      const x = previous + (((raw - previous + 540) % 360) - 180);
      if (i) area += previous * y - x * ring[i - 1][1];
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
      previous = x;
    }
    if (!best || Math.abs(area) > best.area)
      best = { area: Math.abs(area), minX, maxX, minY, maxY };
  }
  const lat = (best.minY + best.maxY) / 2,
    lng = (((best.minX + best.maxX) / 2 + 540) % 360) - 180;
  const span = Math.max(
    best.maxY - best.minY,
    (best.maxX - best.minX) * Math.cos((lat * Math.PI) / 180),
  );
  return { lat, lng, altitude: Math.max(0.12, Math.min(2.2, span / 36)) };
}
// Área esférica en estereorradianes con la orientación de globe.gl (d3-geo): el interior queda
// a la derecha del recorrido, de modo que un anillo invertido encierra casi toda la esfera.
function ringArea(ring) {
  const rad = Math.PI / 180;
  let sum = 0,
    lambda0 = ring[0][0] * rad,
    phi0 = (ring[0][1] * rad) / 2 + Math.PI / 4,
    cos0 = Math.cos(phi0),
    sin0 = Math.sin(phi0);
  for (const [lng, lat] of ring.slice(1)) {
    const lambda = lng * rad,
      phi = (lat * rad) / 2 + Math.PI / 4,
      cos = Math.cos(phi),
      sin = Math.sin(phi),
      delta = lambda - lambda0,
      sign = delta >= 0 ? 1 : -1,
      k = sin0 * sin;
    sum += Math.atan2(
      k * sign * Math.sin(sign * delta),
      cos0 * cos + k * Math.cos(sign * delta),
    );
    [lambda0, cos0, sin0] = [lambda, cos, sin];
  }
  return sum < 0 ? 2 * sum + 4 * Math.PI : 2 * sum;
}
// Descarta anillos que encierran más de media esfera: globe.gl los pinta como el globo entero.
// Los agujeros se miden en sentido inverso, porque recortan el área que queda a su izquierda.
export function globeCountries(features) {
  const half = 2 * Math.PI;
  return features.flatMap((f) => {
    const polygons = (
      f.geometry.type === "Polygon"
        ? [f.geometry.coordinates]
        : f.geometry.coordinates
    )
      .filter(([outer]) => ringArea(outer) <= half)
      .map(([outer, ...holes]) => [
        outer,
        ...holes.filter((hole) => ringArea([...hole].reverse()) <= half),
      ]);
    return polygons.length
      ? [{ ...f, geometry: { type: "MultiPolygon", coordinates: polygons } }]
      : [];
  });
}
export function viewportBox({ lat, lng, altitude }) {
  if (altitude > 1.6) return "-180,-90,180,90";
  const dy = Math.min(85, altitude * 43),
    dx = Math.min(
      180,
      (dy * 1.8) / Math.max(0.15, Math.cos((lat * Math.PI) / 180)),
    );
  const wrap = (x) => ((x + 540) % 360) - 180;
  return [
    dx === 180 ? -180 : wrap(lng - dx),
    Math.max(-90, lat - dy),
    dx === 180 ? 180 : wrap(lng + dx),
    Math.min(90, lat + dy),
  ]
    .map((x) => x.toFixed(2))
    .join(",");
}
