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
        if (fetching) return;
        fetching = true;
        try {
          const response = await fetchAt(t);
          if (request.signal.aborted) return;
          latest = response.data;
          meta.value = response.meta;
          received.value = performance.now();
          remember(latest);
          publish();
          error.value = "";
        } catch {
          if (!request.signal.aborted)
            error.value = "No se pudo actualizar la simulación.";
        } finally {
          fetching = false;
        }
      }
      const anchor = now();
      poll(anchor);
      // The existing simulator accepts a historical UTC instant. Each trail is composed of its returned fixes.
      Promise.allSettled(
        [44, 30, 15, 1].map((m) => fetchAt(anchor - m * minute)),
      ).then((results) => {
        if (request.signal.aborted) return;
        for (const result of results) {
          if (result.status === "fulfilled") remember(result.value.data);
        }
        publish();
      });
      timer = setInterval(() => poll(now()), cadence);
    },
    { immediate: true },
  );
  onBeforeUnmount(stop);
  return { fleet, meta, error, received };
}
