// Mapa del sismo con MapLibre: globo con atmósfera, relieve, Sentinel-2, intensidad, placas y fallas.
// Este módulo es puro (sin MapLibre): construye el estilo y la cámara para poder probarlos.

export const TERRAIN_TILEJSON = "https://tiles.mapterhorn.com/tilejson.json";
// Mosaico anual sin nubes de Sentinel-2 (10 m/píxel, nativo hasta z14) de EOX.
export const SATELLITE_TILES =
  "https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2024_3857/default/g/{z}/{y}/{x}.jpg";
// Teselas reales empaquetadas para la demostración: ±2° alrededor de los cinco puntos de
// los sismos demo (terreno de Mapterhorn z0–6, Sentinel-2 cloudless z0–9) y ±0,65° con
// Sentinel-2 en z10 para el detalle del epicentro.
// Los límites usan ±1,8° desde el sismo para no pedir teselas fuera del paquete. Mapterhorn
// no publica la tesela 6/18/37 (océano); se sirve a nivel del mar, como sus vecinas.
export const DEMO_TILES = {
  terrain: "/maps/demo-tiles/terrain/{z}/{x}/{y}.webp",
  terrainMaxzoom: 6,
  satellite: "/maps/demo-tiles/s2/{z}/{x}/{y}.jpg",
  // Base mundial de baja resolución (z0–3): fuera de la zona se ve la Tierra, no el vacío.
  world: "/maps/demo-tiles/s2-world/{z}/{x}/{y}.jpg",
  worldMaxzoom: 3,
  satelliteMaxzoom: 9,
  detailZoom: 10,
  radius: 1.8,
  detailRadius: 0.5,
};

// Textos de los controles de MapLibre: los lectores de pantalla los anuncian, así que van en
// español como el resto de la interfaz. Las claves son las del idioma por defecto de MapLibre.
export const MAP_LOCALE = {
  "Map.Title": "Mapa interactivo",
  "NavigationControl.ZoomIn": "Acercar",
  "NavigationControl.ZoomOut": "Alejar",
  "NavigationControl.ResetBearing":
    "Arrastra para girar el mapa; haz clic para orientarlo al norte",
  "AttributionControl.ToggleAttribution": "Mostrar u ocultar atribuciones",
  "LogoControl.Title": "Logotipo de MapLibre",
};

export const ATTRIBUTION = {
  terrain: "<a href='https://mapterhorn.com/attribution'>© Mapterhorn</a>",
  satellite:
    "<a href='https://cloudless.eox.at'>EOxCloudless</a> by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2024), <a href='https://creativecommons.org/licenses/by-nc-sa/4.0/'>CC BY-NC-SA 4.0</a>",
  plates:
    "Placas: Bird (2003), PB2002 · H. Ahlenius, Nordpil (<a href='https://github.com/fraxen/tectonicplates'>fraxen/tectonicplates</a>, ODC-By)",
  faults:
    "Fallas: <a href='https://github.com/GEMScienceTools/gem-global-active-faults'>GEM GAF-DB</a>, Styron y Pagani (2020), CC BY-SA 4.0",
  shakemap:
    "Intensidad: <a href='https://earthquake.usgs.gov/data/shakemap/'>USGS ShakeMap</a>",
};

// Atribución en texto plano (sin HTML), con la redacción exacta que exige EOX.
export const ATTRIBUTION_TEXT = {
  satellite:
    "EOxCloudless by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2024), CC BY-NC-SA 4.0.",
};

// Capas de MapLibre que controla cada interruptor del panel.
export const TOGGLES = [
  {
    id: "satellite",
    label: "Satélite sin nubes",
    layers: ["satellite-world", "satellite", "satellite-detail"],
  },
  { id: "relief", label: "Relieve 3D", layers: ["hillshade"], terrain: true },
  { id: "shakemap", label: "Intensidad (ShakeMap)", layers: ["shakemap"] },
  { id: "plates", label: "Placas tectónicas", layers: ["plates"] },
  { id: "faults", label: "Fallas activas", layers: ["faults"] },
];

const wrap = (lng) => ((((lng + 180) % 360) + 360) % 360) - 180;

// Caja [oeste, sur, este, norte] de ±deg alrededor de un punto. Si cruza el antimeridiano,
// el oeste queda mayor que el este (el formato que acepta /layers/faults).
export function regionBox(lng, lat, deg) {
  const south = Math.max(-85, lat - deg),
    north = Math.min(85, lat + deg);
  if (deg >= 180) return [-180, south, 180, north];
  return [wrap(lng - deg), south, wrap(lng + deg), north].map(
    (v) => Math.round(v * 1e4) / 1e4,
  );
}

// Cámara de partida: el planeta entero visto desde el espacio sobre el epicentro, como el
// globo principal. Desde ahí la llegada desciende sin cortes: con proyección de globo no hay
// bordes de mapa plano a ningún zoom.
export function departureCamera([lng, lat]) {
  return { center: [lng, lat], zoom: 1.2, pitch: 0, bearing: 0 };
}

// Cámara de llegada: inclinada sobre el epicentro, más cerca cuanto menor es el sismo.
export function arrivalCamera([lng, lat], magnitude, reducedMotion = false) {
  const m = Number.isFinite(magnitude) ? magnitude : 5;
  return {
    center: [lng, lat],
    zoom: Math.max(5.2, Math.min(8.2, 10.6 - 0.62 * m)),
    pitch: 62,
    bearing: -18,
    duration: reducedMotion ? 0 : 4200,
    essential: true,
  };
}

// Estilo completo. `demo` usa las teselas empaquetadas, acotadas a la región del sismo.
export function quakeMapStyle({ demo, center, shakemap, faults }) {
  const [lng, lat] = center;
  const box = (r) => [
    Math.max(-180, lng - r),
    Math.max(-85, lat - r),
    Math.min(180, lng + r),
    Math.min(85, lat + r),
  ];
  const bounds = demo ? box(DEMO_TILES.radius) : undefined;
  const dem = demo
    ? {
        type: "raster-dem",
        tiles: [DEMO_TILES.terrain],
        encoding: "terrarium",
        tileSize: 512,
        maxzoom: DEMO_TILES.terrainMaxzoom,
        bounds,
        attribution: ATTRIBUTION.terrain,
      }
    : {
        type: "raster-dem",
        url: TERRAIN_TILEJSON,
        encoding: "terrarium",
        tileSize: 512,
        attribution: ATTRIBUTION.terrain,
      };
  const sources = {
    // MapLibre recomienda fuentes separadas para el terreno y el sombreado.
    terrain: dem,
    "hillshade-dem": { ...dem },
    plates: {
      type: "geojson",
      data: "/maps/tectonic-plates-pb2002.json",
      attribution: ATTRIBUTION.plates,
    },
    faults: {
      type: "geojson",
      data: faults || { type: "FeatureCollection", features: [] },
      attribution: ATTRIBUTION.faults,
    },
    shakemap: {
      type: "geojson",
      data: shakemap || { type: "FeatureCollection", features: [] },
      attribution: ATTRIBUTION.shakemap,
    },
  };
  sources.satellite = {
    type: "raster",
    tiles: [demo ? DEMO_TILES.satellite : SATELLITE_TILES],
    tileSize: 256,
    // En demostración la región empieza en z4; por debajo la cubre la base mundial.
    minzoom: demo ? DEMO_TILES.worldMaxzoom + 1 : 0,
    maxzoom: demo ? DEMO_TILES.satelliteMaxzoom : 14,
    bounds,
    attribution: ATTRIBUTION.satellite,
  };
  if (demo)
    sources["satellite-world"] = {
      type: "raster",
      tiles: [DEMO_TILES.world],
      tileSize: 256,
      maxzoom: DEMO_TILES.worldMaxzoom,
      attribution: ATTRIBUTION.satellite,
    };
  // En demostración, un segundo nivel más nítido solo alrededor del epicentro.
  if (demo)
    sources["satellite-detail"] = {
      type: "raster",
      tiles: [DEMO_TILES.satellite],
      tileSize: 256,
      minzoom: DEMO_TILES.detailZoom,
      maxzoom: DEMO_TILES.detailZoom,
      bounds: box(DEMO_TILES.detailRadius),
      attribution: ATTRIBUTION.satellite,
    };
  const layers = [
    {
      id: "background",
      type: "background",
      // Superficie del globo donde aún no hay teselas: océano profundo, no un vacío gris.
      paint: { "background-color": "#0a1a2e" },
    },
  ];
  if (sources["satellite-world"])
    layers.push({
      id: "satellite-world",
      type: "raster",
      source: "satellite-world",
    });
  layers.push({ id: "satellite", type: "raster", source: "satellite" });
  if (sources["satellite-detail"])
    layers.push({
      id: "satellite-detail",
      type: "raster",
      source: "satellite-detail",
    });
  layers.push(
    {
      id: "hillshade",
      type: "hillshade",
      source: "hillshade-dem",
      paint: {
        // El satélite ya trae sombras naturales: el sombreado solo realza el relieve.
        "hillshade-exaggeration": 0.3,
        "hillshade-shadow-color": "#060912",
        "hillshade-highlight-color": "#ffffff",
      },
    },
    {
      id: "plates",
      type: "line",
      source: "plates",
      paint: {
        "line-color": "#ff7a45",
        "line-width": ["interpolate", ["linear"], ["zoom"], 2, 1.2, 8, 3],
        "line-opacity": 0.9,
      },
    },
    {
      id: "faults",
      type: "line",
      source: "faults",
      paint: {
        "line-color": "#ffd166",
        "line-width": ["interpolate", ["linear"], ["zoom"], 3, 0.8, 9, 2.4],
        "line-opacity": 0.85,
      },
    },
    {
      id: "shakemap",
      type: "line",
      source: "shakemap",
      paint: {
        // Color oficial de USGS para cada isolínea de intensidad.
        "line-color": ["coalesce", ["get", "color"], "#ffffff"],
        "line-width": 2.6,
        "line-opacity": 0.95,
      },
    },
  );
  return {
    version: 8,
    // Globo: a poca altura MapLibre pasa solo a Mercator; lejos, la Tierra es una esfera.
    projection: { type: "globe" },
    sources,
    layers,
    sky: {
      // Atmósfera visible desde el espacio, que se desvanece al descender sobre la zona.
      "atmosphere-blend": [
        "interpolate",
        ["linear"],
        ["zoom"],
        0,
        1,
        5,
        1,
        8,
        0,
      ],
      // Con la cámara inclinada, el horizonte se funde en un cielo de altura, sin bordes.
      "sky-color": "#04060f",
      "horizon-color": "#4a7bc0",
      "fog-color": "#0a1a2e",
      "sky-horizon-blend": 0.5,
      "horizon-fog-blend": 0.6,
      "fog-ground-blend": 0.4,
    },
  };
}

// Recorte satelital centrado en un punto, para cuando no hay fotos del lugar: las teselas de
// 256 px a zoom `zoom` que cubren una ventana de width×height píxeles, con su posición en % de
// la ventana, y el ancho real que abarca (Web Mercator: 156 543,03 m/px en el ecuador a z0).
export function satelliteCrop(
  [lng, lat],
  { zoom = 9, width = 640, height = 360, template = SATELLITE_TILES } = {},
) {
  const n = 2 ** zoom,
    size = 256 * n,
    phi = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
  const px = ((lng + 180) / 360) * size,
    py =
      ((1 - Math.log(Math.tan(phi) + 1 / Math.cos(phi)) / Math.PI) / 2) * size;
  const left = px - width / 2,
    top = py - height / 2,
    tiles = [];
  for (
    let ty = Math.floor(top / 256);
    ty <= Math.floor((top + height - 1) / 256);
    ty++
  ) {
    if (ty < 0 || ty >= n) continue;
    for (
      let tx = Math.floor(left / 256);
      tx <= Math.floor((left + width - 1) / 256);
      tx++
    ) {
      const x = ((tx % n) + n) % n;
      tiles.push({
        z: zoom,
        x,
        y: ty,
        url: template.replace("{z}", zoom).replace("{x}", x).replace("{y}", ty),
        left: ((tx * 256 - left) / width) * 100,
        top: ((ty * 256 - top) / height) * 100,
        width: (256 / width) * 100,
        height: (256 / height) * 100,
      });
    }
  }
  const widthKm = (156543.03392 * Math.cos(phi) * width) / n / 1000;
  return { tiles, widthKm: Math.round(widthKm) };
}

// Intensidades presentes en los contornos, ordenadas, con su color oficial (para la leyenda).
export function intensityLegend(shakemap) {
  const seen = new Map();
  for (const f of shakemap?.features || [])
    if (Number.isFinite(f.properties?.mmi))
      seen.set(f.properties.mmi, f.properties.color || "#ffffff");
  return [...seen]
    .sort((a, b) => a[0] - b[0])
    .map(([mmi, color]) => ({ mmi, color }));
}
