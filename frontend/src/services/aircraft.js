import { onBeforeUnmount, shallowRef, ref, watch } from "vue";
import { api } from "./api.js";

const minute = 60000;
const historyWindow = 45 * minute;
const cadence = 10000;
export const wrapLongitude = (n) => ((n + 540) % 360) - 180;

// Keep one historical sample per minute and the two most recent fixes for interpolation.
export function flightTrail(samples, newest) {
  const sorted = [...new Map(samples.map((s) => [s.time, s])).values()]
    .filter((s) => s.time >= newest - historyWindow && s.time <= newest)
    .sort((a, b) => a.time - b.time);
  return sorted.filter(
    (p, i) =>
      i === 0 ||
      i >= sorted.length - 2 ||
      Math.floor(p.time / minute) !== Math.floor(sorted[i - 1].time / minute),
  );
}
export function positionAt(flight, time) {
  const last = flight.trail.at(-1),
    previous = flight.trail.at(-2);
  if (!previous || time >= last.time) return last.coordinates;
  const t = Math.min(
    1,
    Math.max(0, (time - previous.time) / (last.time - previous.time)),
  );
  return [
    wrapLongitude(
      previous.coordinates[0] +
        wrapLongitude(last.coordinates[0] - previous.coordinates[0]) * t,
    ),
    previous.coordinates[1] +
      (last.coordinates[1] - previous.coordinates[1]) * t,
  ];
}
export const flightLabel = (f) =>
  f.callsign || f.registration || f.id.toUpperCase();
export const toFeet = (m) => Math.round(m / 0.3048);
export const toKnots = (kmh) => Math.round(kmh / 1.852);
const compass = ["N", "NE", "E", "SE", "S", "SO", "O", "NO"];
export const cardinal = (deg) => compass[Math.round((deg % 360) / 45) % 8];
export function verticalTrend(fpm) {
  if (!Number.isFinite(fpm)) return "";
  if (fpm > 300) return "asciende";
  if (fpm < -300) return "desciende";
  return "en crucero";
}
// Código squawk de emergencia: 7500 secuestro, 7600 falla de radio, 7700 emergencia general.
export const squawkMeaning = {
  7500: "secuestro",
  7600: "falla de radio",
  7700: "emergencia general",
};
export const isEmergency = (f) =>
  Boolean(f.emergency) || Boolean(squawkMeaning[f.squawk]);
// Color por altitud: ámbar a baja altura, turquesa en ascenso y violeta en crucero alto.
const altitudeStops = [
  [0, [255, 176, 64]],
  [3000, [240, 220, 90]],
  [6000, [110, 235, 160]],
  [9000, [90, 220, 235]],
  [12000, [170, 140, 255]],
];
export function altitudeColor(meters, alpha = 1) {
  const m = Math.min(12000, Math.max(0, Number(meters) || 0));
  const found = altitudeStops.findIndex(([stop]) => stop > m);
  // Índice del extremo superior del tramo que contiene la altitud.
  const upper = found === -1 ? altitudeStops.length - 1 : Math.max(1, found);
  const [from, a] = altitudeStops[upper - 1],
    [to, b] = altitudeStops[upper];
  const t = (m - from) / (to - from);
  const mix = a.map((v, k) => Math.round(v + (b[k] - v) * t));
  return alpha === 1
    ? `rgb(${mix.join(",")})`
    : `rgba(${mix.join(",")},${alpha})`;
}
export const altitudeBands = altitudeStops.map(([m]) => m);
export function fleetSummary(fleet) {
  if (!fleet.length) return null;
  const by = (key) =>
    fleet.reduce(
      (best, f) =>
        (f[key] ?? -Infinity) > (best?.[key] ?? -Infinity) ? f : best,
      null,
    );
  return {
    count: fleet.length,
    highest: by("altitude_m"),
    fastest: by("speed_kmh")?.speed_kmh ? by("speed_kmh") : null,
    emergencies: fleet.filter(isEmergency),
    averageAltitude: Math.round(
      fleet.reduce((sum, f) => sum + f.altitude_m, 0) / fleet.length,
    ),
  };
}
export function useAircraft(enabled, bbox, now) {
  const fleet = shallowRef([]),
    meta = shallowRef(null),
    error = ref(""),
    received = ref(0);
  let timer, controller;
  function stop() {
    controller?.abort();
    clearInterval(timer);
  }
  watch(
    [enabled, bbox],
    ([on, region]) => {
      stop();
      fleet.value = [];
      meta.value = null;
      error.value = "";
      if (!on) return;
      const request = new AbortController();
      controller = request;
      const history = new Map();
      let latest = [],
        fetching = false;
      function remember(rows) {
        for (const row of rows) {
          const time = Date.parse(row.at);
          const samples = history.get(row.id) || [];
          history.set(
            row.id,
            flightTrail(
              [...samples, { time, coordinates: row.coordinates }],
              Math.max(time, samples.at(-1)?.time || 0),
            ),
          );
        }
      }
      function publish() {
        fleet.value = latest.map((row) => ({
          ...row,
          trail: history.get(row.id),
        }));
      }
      const fetchAt = (t) =>
        api(
          "layers/aircraft",
          { bbox: region, at: new Date(t).toISOString() },
          request.signal,
        );
      async function poll(t) {
        if (fetching) return null;
        fetching = true;
        try {
          const response = await fetchAt(t);
          if (request.signal.aborted) return null;
          latest = response.data;
          meta.value = response.meta;
          received.value = performance.now();
          remember(latest);
          publish();
          error.value = "";
          return response;
        } catch {
          if (!request.signal.aborted)
            error.value = "No se pudo actualizar el tráfico aéreo.";
          return null;
        } finally {
          fetching = false;
        }
      }
      const anchor = now();
      poll(anchor).then((first) => {
        // El simulador acepta un instante UTC histórico: cada estela se compone con esas lecturas.
        // El tráfico en vivo solo conoce el presente y construye su estela al sondear.
        if (first?.meta.mode !== "simulated") return;
        Promise.allSettled(
          [44, 30, 15, 1].map((m) => fetchAt(anchor - m * minute)),
        ).then((results) => {
          if (request.signal.aborted) return;
          for (const result of results) {
            if (result.status === "fulfilled") remember(result.value.data);
          }
          publish();
        });
      });
      timer = setInterval(() => poll(now()), cadence);
    },
    { immediate: true },
  );
  onBeforeUnmount(stop);
  return { fleet, meta, error, received };
}
