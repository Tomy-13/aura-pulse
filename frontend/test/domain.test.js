import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { AstroTime } from "astronomy-engine";
import {
  flightTrail,
  positionAt,
  altitudeColor,
  fleetSummary,
  verticalTrend,
  cardinal,
  flightLabel,
  isEmergency,
} from "../src/services/aircraft.js";
import {
  smallEcliptic,
  minorBodies,
  modeledPerihelion,
  physical,
  visual,
  trajectory,
  focusTrail,
  bodies,
  bodyRadius,
  place,
  realPosition,
  AU_KM,
} from "../src/services/solar.js";
import { apparentRadius, beaconAlpha } from "../src/services/bodyBeacons.js";
import { dataAlpha, noDataGlsl } from "../src/services/nasaImagery.js";
import {
  ATTRIBUTION,
  DEMO_TILES,
  MAP_LOCALE,
  departureCamera,
  satelliteCrop,
  TOGGLES,
  arrivalCamera,
  intensityLegend,
  quakeMapStyle,
  regionBox,
} from "../src/services/quakeMap.js";
import {
  recordFor,
  orbitPosition,
  orbitTrack,
  nextPass,
  orbitTracks,
  footprint,
  telemetry,
} from "../src/services/orbit.js";
import {
  readObservation,
  encodeObservation,
  countryCamera,
  globeCountries,
  viewportBox,
} from "../src/services/observation.js";
import {
  mmiRoman,
  mmiColor,
  pagerLabel,
  formatPopulation,
  cityLabel,
  sequenceSummary,
  dayBars,
} from "../src/services/quake.js";
import { latestRequest } from "../src/services/api.js";
import { subsolarPoint, equatorialToGlobe } from "../src/services/sun.js";
import { Vector3 } from "three";

test("escala real: tamaños y distancias físicas en UA, escala didáctica intacta", () => {
  const date = new Date("2026-12-07T12:00:00Z");
  // El Sol mide ~109 Tierras de diámetro y Júpiter ~11.
  assert.ok(
    Math.abs(bodyRadius("Sun", "real") / bodyRadius("Earth", "real") - 109.2) <
      0.1,
  );
  assert.ok(
    Math.abs(
      bodyRadius("Jupiter", "real") / bodyRadius("Earth", "real") - 10.97,
    ) < 0.01,
  );
  assert.equal(bodyRadius("Earth", "real"), 6371 / AU_KM);
  assert.equal(bodyRadius("Earth", "didactic"), bodies.Earth[4]);
  // La Tierra está a ~1 UA del Sol y la Luna a ~384.400 km de la Tierra.
  const earth = realPosition("Earth", date),
    moon = realPosition("Moon", date);
  assert.ok(
    Math.abs(Math.hypot(...earth) - physical("Earth", date).Length()) < 1e-12,
  );
  const lunar = Math.hypot(...moon.map((v, i) => v - earth[i])) * AU_KM;
  assert.ok(lunar > 356000 && lunar < 407000, `Luna a ${lunar} km`);
  // Neptuno a ~30 UA; la escala didáctica sigue siendo la logarítmica.
  assert.ok(
    Math.abs(Math.hypot(...realPosition("Neptune", date)) - 29.9) < 0.3,
  );
  assert.deepEqual(place("Mars", date, "didactic"), visual("Mars", date));
  assert.deepEqual(place("Mars", date, "real"), realPosition("Mars", date));
  // La órbita real de la Tierra se mantiene cerca de 1 UA.
  for (const p of trajectory("Earth", date, "real"))
    assert.ok(Math.abs(Math.hypot(...p) - 1) < 0.02);
  // La escala viaja en la URL: real por defecto.
  assert.equal(readObservation("?scene=solar").scale, "real");
  const s = readObservation("?scene=solar&scale=didactic");
  assert.equal(s.scale, "didactic");
  assert.deepEqual(readObservation(encodeObservation(s)), s);
});

test("balizas: visibles mientras el cuerpo mide menos de unos píxeles", () => {
  // La Tierra vista desde 1 UA con 800 px de alto y 52° de campo: ~0,04 px.
  const earth = apparentRadius(6371 / AU_KM, 1, 52, 800);
  assert.ok(earth < 0.1);
  assert.equal(beaconAlpha(earth), 1);
  assert.equal(beaconAlpha(10), 0);
  assert.ok(beaconAlpha(3) > beaconAlpha(5));
  // Duplicar la distancia reduce el radio aparente a la mitad.
  assert.ok(
    Math.abs(
      apparentRadius(1, 4, 52, 800) * 2 - apparentRadius(1, 2, 52, 800),
    ) < 1e-9,
  );
});
import { Body, Equator, Observer } from "astronomy-engine";
import {
  equatorial,
  galactic,
  starColor,
} from "../src/services/celestialSky.js";

test("cielo: catálogo real, alineación galáctica y marco sidéreo coherente con el Sol", () => {
  const near = (a, b, tol, msg) =>
    assert.ok(Math.abs(a - b) < tol, `${msg}: ${a} ≉ ${b}`);
  // Centro galáctico (Sgr A*) y Nubes de Magallanes en coordenadas galácticas.
  const center = galactic(equatorial(266.405, -28.936));
  near(Math.min(center.l, 360 - center.l), 0, 0.05, "l del centro");
  near(center.b, 0, 0.05, "b del centro");
  const lmc = galactic(equatorial(80.894, -69.756));
  near(lmc.l, 280.47, 0.1, "l de la Gran Nube");
  near(lmc.b, -32.89, 0.1, "b de la Gran Nube");
  // Catálogo: ~9.100 estrellas y Sirio (α CMa) como la más brillante.
  const { stars } = JSON.parse(
    fs.readFileSync(
      new URL("../public/maps/bright-stars.json", import.meta.url),
    ),
  );
  assert.ok(stars.length / 4 > 9000);
  let brightest = 0;
  for (let i = 0; i < stars.length; i += 4)
    if (stars[i + 2] < stars[brightest + 2]) brightest = i;
  near(stars[brightest], 101.287, 0.01, "AR de Sirio");
  near(stars[brightest + 1], -16.716, 0.01, "Dec de Sirio");
  near(stars[brightest + 2], -1.46, 0.01, "magnitud de Sirio");
  // Color por temperatura: azulado para B−V negativo, rojizo para B−V alto.
  const [rb, , bb] = starColor(-0.3),
    [rr, , br] = starColor(1.8);
  assert.ok(bb > rb && rr > br);
  // El marco sidéreo lleva la dirección del Sol al mismo punto que subsolarPoint.
  const date = new Date("2026-12-07T12:00:00Z");
  const sun = Equator(Body.Sun, date, new Observer(0, 0, 0), true, true);
  const m = equatorialToGlobe(date),
    e = equatorial(sun.ra * 15, sun.dec);
  const w = [0, 3, 6].map(
    (r) => m[r] * e[0] + m[r + 1] * e[1] + m[r + 2] * e[2],
  );
  // Convención de three-globe: φ = 90° − lat, θ = 90° − lng.
  const { lat, lng } = subsolarPoint(date),
    phi = ((90 - lat) * Math.PI) / 180,
    theta = ((90 - lng) * Math.PI) / 180;
  const expected = [
    Math.sin(phi) * Math.cos(theta),
    Math.cos(phi),
    Math.sin(phi) * Math.sin(theta),
  ];
  w.forEach((v, i) => near(v, expected[i], 1e-9, "eje " + i));
});
import {
  smallBodyGeometry,
  shapeProfiles,
} from "../src/services/smallBodyShape.js";
import { createCometTail, tailParticles } from "../src/services/cometTail.js";

test("formas de cuerpos menores: deterministas, radio medio 1 y siluetas reconocibles", () => {
  const size = (id) => {
    const g = smallBodyGeometry(id, 3);
    g.computeBoundingBox();
    return { g, s: g.boundingBox.max.clone().sub(g.boundingBox.min) };
  };
  for (const id of Object.keys(shapeProfiles)) {
    const { g } = size(id),
      p = g.attributes.position.array;
    assert.ok(p.every(Number.isFinite), id);
    assert.deepEqual(p, smallBodyGeometry(id, 3).attributes.position.array);
    let mean = 0;
    for (let i = 0; i < p.length; i += 3)
      mean += Math.hypot(p[i], p[i + 1], p[i + 2]);
    assert.ok(Math.abs(mean / (p.length / 3) - 1) < 1e-6, id);
    assert.equal(g.attributes.color.count, g.attributes.position.count);
  }
  // Eros mide unos 34 × 11 × 11 km: claramente alargado.
  const eros = size("Eros").s;
  assert.ok(eros.x / Math.max(eros.y, eros.z) > 2);
  // Vesta es casi esférico.
  const vesta = size("Vesta").s;
  assert.ok(vesta.x / vesta.z < 1.3);
  // 67P: el cuello entre lóbulos es más estrecho que los lóbulos.
  const duck = smallBodyGeometry("Churyumov", 4).attributes.position;
  const width = (x0) => {
    let w = 0;
    for (let i = 0; i < duck.count; i++)
      if (Math.abs(duck.getX(i) - x0) < 0.08)
        w = Math.max(w, Math.hypot(duck.getY(i), duck.getZ(i)));
    return w;
  };
  assert.ok(width(0.2) < width(-0.5) && width(0.2) < width(0.75));
});

test("cola de cometa: partículas deterministas y marco antisolar con polvo rezagado", () => {
  const a = tailParticles(),
    b = tailParticles();
  assert.deepEqual(a, b);
  assert.deepEqual(
    [0, 1, 2].map((k) => a.kind.filter((v) => v === k).length),
    [260, 1100, 1500],
  );
  const tail = createCometTail();
  tail.update({
    nucleus: new Vector3(2, 0, 0),
    velocity: new Vector3(0, 0.3, 0.1),
    strength: 0.5,
  });
  const along = new Vector3(1, 0, 0).applyQuaternion(tail.object.quaternion);
  const behind = new Vector3(0, 1, 0).applyQuaternion(tail.object.quaternion);
  assert.ok(along.distanceTo(new Vector3(1, 0, 0)) < 1e-9);
  assert.ok(behind.dot(new Vector3(0, -0.3, -0.1).normalize()) > 0.999);
  tail.update({
    nucleus: new Vector3(5, 0, 0),
    velocity: new Vector3(0, 1, 0),
    strength: 0,
  });
  assert.equal(tail.object.visible, false);
  tail.dispose();
});

test("punto subsolar en equinoccio, solsticio y el instante demo", () => {
  const near = (actual, expected, tolerance) =>
    assert.ok(
      Math.abs(actual - expected) < tolerance,
      `${actual} ≉ ${expected}`,
    );
  // Equinoccio de marzo de 2026, 14:46 UTC: el Sol cruza el ecuador.
  near(subsolarPoint(new Date("2026-03-20T14:46:00Z")).lat, 0, 0.02);
  // Solsticio de diciembre de 2026, 20:50 UTC: declinación mínima.
  near(subsolarPoint(new Date("2026-12-21T20:50:00Z")).lat, -23.44, 0.01);
  // Instante demo: ecuación del tiempo ≈ +8,6 min, el Sol cruza Greenwich a las 11:51 UTC.
  const demo = subsolarPoint(new Date("2026-12-07T12:00:00Z"));
  near(demo.lat, -22.64, 0.05);
  near(demo.lng, -2.15, 0.1);
  // La longitud queda en [-180, 180).
  const lng = subsolarPoint(new Date("2026-12-07T00:00:00Z")).lng;
  assert.ok(lng >= -180 && lng < 180);
  near(Math.abs(lng), 177.8, 0.2);
});
test("Horizons J2000, centro Sol, EQJ, AU. Tolerancia 0.0001 UA", () => {
  const ref = JSON.parse(
    fs.readFileSync(new URL("./fixtures/jpl-j2000.json", import.meta.url)),
  );
  for (const [body, expected] of Object.entries(ref)) {
    const { x, y, z } = physical(body, AstroTime.FromTerrestrialTime(0));
    assert.ok(
      Math.hypot(x - expected[0], y - expected[1], z - expected[2]) < 0.0001,
    );
  }
  const date = new Date("2026-12-07T12:00:00Z");
  for (const body of Object.keys(bodies)) {
    assert.ok(visual(body, date).every(Number.isFinite));
  }
  assert.ok(trajectory("Moon", date).every((p) => Math.hypot(...p) < 3));
});
test("selección, capas, evento y cámara sobreviven al enlace", () => {
  const s = readObservation(
    "?country=CHL&layers=iss,weather&event=x&rotate=0&altitude=.5&scene=solar",
  );
  assert.deepEqual(readObservation(encodeObservation(s)), s);
  const c = countryCamera({
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [179, -16],
          [-179, -16],
          [-179, -18],
          [179, -18],
          [179, -16],
        ],
      ],
    },
  });
  assert.equal(Math.abs(c.lng), 180);
  assert.ok(c.altitude < 1);
  assert.ok(Number(viewportBox(c).split(",")[0]) > 0);
});
test("la astilla de Sudán redondeada a 5 decimales no cubre el globo", () => {
  // Parte degenerada que devolvía /api/v1/countries tras ST_MakeValid y el redondeo a 5 decimales.
  const sliver = [
    [33.96339, 9.46428],
    [33.97498, 8.68456],
    [33.96339, 9.46429],
    [33.96339, 9.46428],
  ];
  const sudan = [
    [22, 22],
    [38, 22],
    [38, 9],
    [22, 9],
    [22, 22],
  ];
  const [f] = globeCountries([
    {
      type: "Feature",
      id: "SDN",
      properties: { name: "Sudán" },
      geometry: { type: "MultiPolygon", coordinates: [[sudan], [sliver]] },
    },
  ]);
  assert.deepEqual(f.geometry.coordinates, [[sudan]]);
  assert.deepEqual(
    globeCountries([
      { id: "SDN", geometry: { type: "Polygon", coordinates: [sliver] } },
    ]),
    [],
  );
  const lesotho = [
    [27, -30.5],
    [29, -30.5],
    [29, -28.5],
    [27, -28.5],
    [27, -30.5],
  ];
  const [zaf] = globeCountries([
    {
      id: "ZAF",
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [16, -22],
            [33, -22],
            [33, -35],
            [16, -35],
            [16, -22],
          ],
          lesotho,
        ],
      },
    },
  ]);
  assert.deepEqual(zaf.geometry.coordinates[0][1], lesotho);
});
test("una respuesta tardía no reemplaza a una nueva", async () => {
  const r = latestRequest();
  const values = [];
  let complete;
  const old = r.run(
    () => new Promise((resolve) => (complete = resolve)),
    (v) => values.push(v),
    assert.fail,
  );
  await r.run(
    async () => 2,
    (v) => values.push(v),
    assert.fail,
  );
  complete(1);
  await old;
  assert.deepEqual(values, [2]);
});
test("EEI estimada y paso geométrico dentro de la ventana", () => {
  const record = recordFor({
    NORAD_CAT_ID: "25544",
    EPOCH: "2026-12-07T12:00:00",
    MEAN_MOTION: 15.49,
    ECCENTRICITY: 0.0005,
    INCLINATION: 51.64,
    RA_OF_ASC_NODE: 104.2,
    ARG_OF_PERICENTER: 54.5,
    MEAN_ANOMALY: 61.3,
    MEAN_MOTION_DOT: 0.00013,
    MEAN_MOTION_DDOT: 0,
    BSTAR: 0.00022,
  });
  const date = new Date("2026-12-07T12:00:00Z"),
    p = orbitPosition(record, date);
  assert.ok(p.km > 300 && p.km < 500);
  assert.ok(orbitTrack(record, date).length >= 40);
  const pass = nextPass(record, date, -33.45, -70.66);
  assert.ok(
    Date.parse(pass.time) >= +date &&
      Date.parse(pass.time) <= +date + 48 * 3600000,
  );
});

test("telemetría de la EEI: periodo, altitud, huella y fracción en sombra", () => {
  const record = recordFor({
    OBJECT_NAME: "ISS DEMO",
    NORAD_CAT_ID: "25544",
    EPOCH: "2026-12-07T12:00:00",
    MEAN_MOTION: 15.49,
    ECCENTRICITY: 0.0005,
    INCLINATION: 51.64,
    RA_OF_ASC_NODE: 104.2,
    ARG_OF_PERICENTER: 54.5,
    MEAN_ANOMALY: 61.3,
    MEAN_MOTION_DOT: 0.00013,
    MEAN_MOTION_DDOT: 0,
    BSTAR: 0.00022,
  });
  const date = new Date("2026-12-07T12:00:00Z"),
    t = telemetry(record, date, { lat: -33.45, lng: -70.66 });
  // SGP4 recupera el movimiento medio de Brouwer: difiere unas milésimas del valor del OMM.
  assert.ok(Math.abs(t.periodMin - 1440 / 15.49) < 0.05);
  assert.ok(t.speedKmh > 27000 && t.speedKmh < 28000);
  assert.ok(t.perigeeKm < t.km && t.km < t.apogeeKm + 5);
  assert.ok(t.elevationDeg >= -90 && t.elevationDeg <= 90);
  // La huella llega al horizonte: ángulo central = acos(R / (R + h)).
  const f = footprint(t.lat, t.lng, t.km);
  assert.ok(f.radiusKm > 2000 && f.radiusKm < 2600);
  assert.equal(f.coords.length, 73);
  // Una órbita completa pasa entre 30 % y 40 % del tiempo en sombra.
  let dark = 0;
  const minutes = Math.round(t.periodMin);
  for (let m = 0; m < minutes; m++)
    if (!telemetry(record, new Date(+date + m * 60000)).sunlit) dark++;
  assert.ok(dark / minutes > 0.25 && dark / minutes < 0.42, String(dark));
  const tracks = orbitTracks(record, date);
  assert.equal(tracks.past.length, 46);
  assert.equal(tracks.future.length, 93);
});

test("vectores eclípticos de cuatro cuerpos menores frente a JPL Horizons en su época", () => {
  const vectors = JSON.parse(
    fs.readFileSync(
      new URL("./fixtures/jpl-small-bodies.json", import.meta.url),
    ),
  );
  const time = AstroTime.FromTerrestrialTime(2461381.5 - 2451545);
  for (const [id, v] of Object.entries(vectors)) {
    const point = smallEcliptic(id, time);
    assert.ok(Math.hypot(...point.map((n, i) => n - v[i])) < 1e-8, id);
  }
});
test("estela cronológica con interpolación a través del antimeridiano", () => {
  const previous = { time: 1000, coordinates: [179, 0] },
    latest = { time: 11000, coordinates: [-179, 2] };
  const trail = flightTrail([latest, previous, latest], latest.time);
  assert.equal(trail.length, 2);
  assert.deepEqual(positionAt({ trail }, 6000), [-180, 1]);
});

test("el acceso al perihelio enfoca la distancia mínima de la órbita del modelo", () => {
  const date = new Date("2026-12-07T12:00:00Z");
  for (const id of ["Halley", "Churyumov"]) {
    const closest = modeledPerihelion(id, date);
    const body = minorBodies[id];
    assert.ok(Math.abs(+date - closest) <= (body.period * 86400000) / 2);
    assert.ok(
      Math.abs(physical(id, closest).Length() - body.a * (1 - body.e)) < 1e-7,
    );
  }
});

test("ficha sísmica: escalas, etiquetas y resumen de la secuencia", () => {
  assert.equal(mmiRoman(7.84), "VIII");
  assert.equal(mmiRoman(0.2), "I");
  assert.equal(mmiRoman(12), "X");
  assert.equal(mmiColor(6), "#ffff00");
  assert.match(pagerLabel("orange"), /Naranja/);
  assert.equal(pagerLabel("ninguna"), "");
  assert.equal(formatPopulation(163000), "163.000 hab.");
  assert.equal(formatPopulation(2500000), "2,5 M hab.");
  assert.equal(formatPopulation(null), "");
  assert.equal(
    cityLabel({ distance_km: 12, direction: "NE" }),
    "12 km al noreste de",
  );
  assert.equal(
    sequenceSummary({
      radius_km: 150,
      after: { count: 1 },
      before: { count: 0 },
    }),
    "1 réplica en los 7 días siguientes y sin sismos previos en los 30 días anteriores (radio de 150 km).",
  );
  assert.deepEqual(dayBars([0, 4, 2]), [0, 1, 0.5]);
  assert.deepEqual(dayBars([0, 0]), [0, 0]);
});

test("color por altitud, resumen de flota y datos de vuelo", () => {
  assert.equal(altitudeColor(0), "rgb(255,176,64)");
  assert.equal(altitudeColor(12000), "rgb(170,140,255)");
  assert.equal(altitudeColor(99999), altitudeColor(12000));
  assert.equal(altitudeColor(-50), altitudeColor(0));
  assert.match(altitudeColor(6000, 0.5), /^rgba\(110,235,160,0\.5\)$/);
  assert.equal(verticalTrend(1500), "asciende");
  assert.equal(verticalTrend(-900), "desciende");
  assert.equal(verticalTrend(40), "en crucero");
  assert.equal(verticalTrend(undefined), "");
  assert.equal(cardinal(0), "N");
  assert.equal(cardinal(200), "S");
  assert.equal(cardinal(359), "N");
  const fleet = [
    { id: "e48d3e", callsign: "LAN800", altitude_m: 11000, speed_kmh: 890 },
    { id: "abcdef", altitude_m: 3000, speed_kmh: 460, squawk: "7700" },
    { id: "SIM-001", altitude_m: 8000 },
  ];
  const summary = fleetSummary(fleet);
  assert.equal(summary.count, 3);
  assert.equal(summary.highest.id, "e48d3e");
  assert.equal(summary.fastest.id, "e48d3e");
  assert.equal(summary.averageAltitude, 7333);
  assert.deepEqual(
    summary.emergencies.map((f) => f.id),
    ["abcdef"],
  );
  assert.equal(fleetSummary([]), null);
  assert.equal(flightLabel(fleet[0]), "LAN800");
  assert.equal(flightLabel(fleet[1]), "ABCDEF");
  assert.equal(isEmergency({ emergency: "general" }), true);
  assert.equal(isEmergency({ squawk: "1200" }), false);
});

test("la imagen NASA trata el negro puro como ausencia de datos", () => {
  // Negro de MODIS y su ruido JPEG: transparente, deja ver el mapa base.
  assert.equal(dataAlpha(0, 0, 0), 0);
  assert.equal(dataAlpha(3, 2, 3), 0);
  // El océano oscuro y la tierra real se conservan.
  assert.equal(dataAlpha(0, 18, 40), 1);
  assert.equal(dataAlpha(120, 90, 60), 1);
  // La transición es monótona.
  const ramp = [4, 6, 8, 10, 12].map((v) => dataAlpha(v, 0, 0));
  assert.ok(ramp.every((a, i) => i === 0 || a >= ramp[i - 1]));
  assert.match(noDataGlsl(), /smoothstep\(0\.00\d+, 0\.0\d+, auraPeak\)/);
});

// Distancia mínima de un punto a una polilínea (en las unidades de la escena).
function distanceToPolyline(point, vertices) {
  let best = Infinity;
  for (let i = 1; i < vertices.length; i++) {
    const a = vertices[i - 1],
      b = vertices[i];
    const ab = b.map((n, j) => n - a[j]),
      ap = point.map((n, j) => n - a[j]);
    const len = ab.reduce((sum, n) => sum + n * n, 0);
    const t = len
      ? Math.min(
          1,
          Math.max(0, ap.reduce((sum, n, j) => sum + n * ab[j], 0) / len),
        )
      : 0;
    best = Math.min(best, Math.hypot(...ap.map((n, j) => n - t * ab[j])));
  }
  return best;
}
test("a escala real el cuerpo permanece sobre su tramo denso de órbita", () => {
  const date = new Date("2026-12-07T12:00:00Z");
  for (const id of [
    "Mercury",
    "Earth",
    "Neptune",
    "Moon",
    "Churyumov",
    "Halley",
  ]) {
    const trail = focusTrail(id, date, "real");
    const origin = trail.anchor || place("Earth", date, "real");
    const vertices = trail.points.map((p) => p.map((n, j) => n + origin[j]));
    assert.equal(trail.points.length, 241);
    // En cualquier instante dentro de la ventana el cuerpo queda a menos de un radio de la línea.
    for (const fraction of [0, 0.2, -0.3]) {
      const t = new Date(+date + fraction * trail.halfSpanMs);
      const here =
        id === "Moon"
          ? place(id, t, "real").map(
              (n, j) =>
                n -
                place("Earth", t, "real")[j] +
                place("Earth", date, "real")[j],
            )
          : place(id, t, "real");
      const gap = distanceToPolyline(here, vertices);
      assert.ok(
        gap < bodyRadius(id, "real"),
        `${id}: ${gap} UA fuera de la línea`,
      );
    }
  }
  assert.equal(focusTrail("Sun", date, "real"), null);
});
test("la órbita general de un cometa se cierra y pasa por el perihelio", () => {
  const date = new Date("2026-12-07T12:00:00Z");
  for (const id of ["Halley", "Churyumov"]) {
    const orbit = trajectory(id, date, "real");
    assert.equal(orbit.length, 1025);
    assert.ok(
      Math.hypot(...orbit[0].map((n, j) => n - orbit.at(-1)[j])) < 1e-9,
    );
    const nearest = Math.min(...orbit.map((p) => Math.hypot(...p)));
    const b = minorBodies[id];
    assert.ok(Math.abs(nearest - b.a * (1 - b.e)) < 0.01, id);
  }
});

test("mapa del sismo: caja regional, cámara de llegada y estilo con atribuciones", () => {
  assert.deepEqual(regionBox(-71.2, -30.6, 6), [-77.2, -36.6, -65.2, -24.6]);
  // Cruza el antimeridiano: el oeste queda mayor que el este, como acepta /layers/faults.
  assert.deepEqual(
    regionBox(178.44, -17.8, 6),
    [172.44, -23.8, -175.56, -11.8],
  );
  assert.deepEqual(regionBox(0, 84, 6), [-6, 78, 6, 85]);
  const big = arrivalCamera([-71, -30], 8),
    small = arrivalCamera([-71, -30], 4);
  assert.ok(small.zoom > big.zoom && big.zoom >= 5.2 && small.zoom <= 8.2);
  assert.equal(arrivalCamera([0, 0], 6, true).duration, 0);
  assert.equal(
    arrivalCamera([0, 0], undefined).zoom,
    arrivalCamera([0, 0], 5).zoom,
  );
  const live = quakeMapStyle({ demo: false, center: [-71, -30] });
  // Globo con atmósfera: alejarse muestra un planeta, no un mapa plano con bordes.
  assert.deepEqual(live.projection, { type: "globe" });
  assert.equal(live.sky["atmosphere-blend"][0], "interpolate");
  assert.deepEqual(departureCamera([-71, -30]), {
    center: [-71, -30],
    zoom: 1.2,
    pitch: 0,
    bearing: 0,
  });
  assert.equal(
    live.sources.terrain.url,
    "https://tiles.mapterhorn.com/tilejson.json",
  );
  assert.equal(live.sources.terrain.encoding, "terrarium");
  // Cada fuente lleva su atribución y cada interruptor controla capas existentes.
  for (const source of Object.values(live.sources))
    assert.ok(Object.values(ATTRIBUTION).includes(source.attribution));
  // Cada interruptor controla capas reales; el detalle de Sentinel-2 solo existe en demo.
  const demoStyle = quakeMapStyle({ demo: true, center: [-71, -30] });
  const ids = live.layers.map((l) => l.id),
    demoIds = demoStyle.layers.map((l) => l.id);
  for (const t of TOGGLES)
    for (const id of t.layers) {
      assert.ok(demoIds.includes(id), id);
      assert.ok(
        ids.includes(id) ||
          ["satellite-detail", "satellite-world"].includes(id),
        id,
      );
    }
  // El fondo es Sentinel-2 sin nubes (nativo hasta z14). La imagen NASA del día se retiró:
  // no aportaba sobre el mosaico sin nubes.
  assert.equal(live.layers[1].id, "satellite");
  assert.equal(live.sources.satellite.maxzoom, 14);
  assert.match(
    live.sources.satellite.attribution,
    /Copernicus Sentinel data 2024/,
  );
  assert.equal(
    TOGGLES.find((t) => t.id === "imagery"),
    undefined,
  );
  assert.equal(live.sources.imagery, undefined);
  assert.deepEqual(
    intensityLegend({
      features: [
        { properties: { mmi: 4, color: "#80ffff" } },
        { properties: { mmi: 2.5, color: "#bfccff" } },
        { properties: { mmi: 4, color: "#80ffff" } },
        { properties: {} },
      ],
    }),
    [
      { mmi: 2.5, color: "#bfccff" },
      { mmi: 4, color: "#80ffff" },
    ],
  );
});

test("mapa del sismo: los controles de MapLibre se anuncian en español", () => {
  // Una clave mal escrita se ignora sin aviso y el control vuelve al inglés.
  const source = fs.readFileSync(
    new URL(
      "../node_modules/maplibre-gl/dist/maplibre-gl-dev.mjs",
      import.meta.url,
    ),
    "utf8",
  );
  for (const [key, text] of Object.entries(MAP_LOCALE)) {
    assert.ok(source.includes(`"${key}":`), key);
    assert.ok(text && !/zoom|map\b/i.test(text), text);
  }
});

test("vista satelital sin fotos: recorte centrado en el epicentro con su ancho real", () => {
  // En el ecuador, a z9, un píxel mide 156 543,03 / 2^9 = 305,7 m: 640 px son 195,7 km.
  const equator = satelliteCrop([0, 0]);
  assert.equal(equator.widthKm, 196);
  // El epicentro queda en el centro de la ventana: el píxel 65 536 cae en la mitad.
  const center = equator.tiles.find((t) => t.x === 256 && t.y === 256);
  assert.equal(center.left, 50);
  assert.equal(center.top, 50);
  // Cubre la ventana de 640×360 sin huecos: de 65 216 a 65 855 px son las columnas 254–257,
  // y de 65 356 a 65 715 px las filas 255–256 (4×2 teselas de 256 px).
  assert.equal(equator.tiles.length, 8);
  assert.deepEqual(
    [...new Set(equator.tiles.map((t) => t.x))],
    [254, 255, 256, 257],
  );
  assert.match(
    center.url,
    /s2cloudless-2024_3857\/default\/g\/9\/256\/256\.jpg$/,
  );
  // Más cerca del polo el mismo recorte abarca menos (cos φ).
  assert.ok(satelliteCrop([0, 60]).widthKm < 100);
  // Cruza el antimeridiano sin pedir teselas inexistentes.
  for (const t of satelliteCrop([179.9, -17]).tiles)
    assert.ok(t.x >= 0 && t.x < 512, t.url);
});

test("mapa del sismo en demostración: cada tesela que se pedirá está empaquetada", () => {
  const tx = (lng, z) => Math.floor(((lng + 180) / 360) * 2 ** z);
  const ty = (lat, z) => {
    const r = (lat * Math.PI) / 180;
    return Math.floor(
      ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z,
    );
  };
  const demo = JSON.parse(
    fs.readFileSync(
      new URL("../../backend/data/demo-earthquakes.json", import.meta.url),
    ),
  ).features;
  assert.equal(demo.length, 65);
  let checked = 0;
  for (const quake of demo) {
    const style = quakeMapStyle({
      demo: true,
      center: quake.geometry.coordinates,
    });
    for (const name of ["terrain", "satellite", "satellite-detail"]) {
      const source = style.sources[name],
        [west, south, east, north] = source.bounds;
      for (let z = source.minzoom ?? 0; z <= source.maxzoom; z++)
        for (let x = tx(west, z); x <= tx(Math.min(east, 179.9999), z); x++)
          for (let y = ty(north, z); y <= ty(south, z); y++) {
            const file = source.tiles[0]
              .replace("{z}", z)
              .replace("{x}", x)
              .replace("{y}", y);
            assert.ok(
              fs.existsSync(new URL("../public" + file, import.meta.url)),
              file,
            );
            checked++;
          }
    }
    // La vista satelital de la ficha (sin fotos en demo) también sale del paquete.
    for (const t of satelliteCrop(quake.geometry.coordinates, {
      template: DEMO_TILES.satellite,
    }).tiles) {
      assert.ok(
        fs.existsSync(new URL("../public" + t.url, import.meta.url)),
        t.url,
      );
      checked++;
    }
  }
  // La base mundial (z0–3) está completa: fuera de la zona nunca se ve el vacío.
  const world = quakeMapStyle({ demo: true, center: [0, 0] }).sources[
    "satellite-world"
  ];
  for (let z = 0; z <= world.maxzoom; z++)
    for (let x = 0; x < 2 ** z; x++)
      for (let y = 0; y < 2 ** z; y++) {
        const file = world.tiles[0]
          .replace("{z}", z)
          .replace("{x}", x)
          .replace("{y}", y);
        assert.ok(
          fs.existsSync(new URL("../public" + file, import.meta.url)),
          file,
        );
      }
  assert.ok(checked > 1000);
  assert.ok(DEMO_TILES.radius < 2);
});
