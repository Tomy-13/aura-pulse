<script setup>
import {
  ref,
  shallowRef,
  computed,
  watch,
  onMounted,
  onBeforeUnmount,
} from "vue";
import { api, latestRequest } from "../services/api.js";
const props = defineProps({
  obs: Object,
  fleet: Array,
  flight: String,
  aviationMeta: Object,
  aviationError: String,
  demo: Boolean,
  reference: Date,
  imageryFailed: Number,
});
const emit = defineEmits(["render", "site", "date", "flight", "focusFlight"]);
const active = (k) => props.obs.layers.includes(k);
const responses = {},
  errors = {},
  requests = {};
for (const k of ["weather", "imagery", "iss"]) {
  responses[k] = shallowRef(null);
  errors[k] = ref("");
  requests[k] = latestRequest();
}
const weather = responses.weather,
  iss = responses.iss,
  imagery = responses.imagery;
const lat = ref(props.obs.siteLat),
  lng = ref(props.obs.siteLng);
watch(
  () => [props.obs.siteLat, props.obs.siteLng],
  ([a, b]) => {
    lat.value = a;
    lng.value = b;
  },
);
function applySite() {
  if (
    Number.isFinite(lat.value) &&
    Number.isFinite(lng.value) &&
    Math.abs(lat.value) <= 90 &&
    Math.abs(lng.value) <= 180
  )
    emit("site", { lat: lat.value, lng: lng.value });
}
const clock = ref(Date.now()),
  start = Date.now();
const displayTime = () =>
  props.demo
    ? new Date(+props.reference + clock.value - start)
    : new Date(clock.value);
const date = computed(
  () => props.obs.imageDate || props.reference.toISOString().slice(0, 10),
);
const orbit = shallowRef(),
  record = shallowRef(),
  track = shallowRef([]),
  pass = ref(null),
  failedImage = ref(false);
watch(
  () => props.imageryFailed,
  () => {
    failedImage.value = true;
  },
);
function load(k, args, reset = true) {
  requests[k].cancel();
  if (reset) responses[k].value = null;
  errors[k].value = "";
  if (!active(k)) return;
  requests[k].run(
    (s) => api("layers/" + k, args, s),
    (r) => (responses[k].value = r),
    () => (errors[k].value = "Consulta interrumpida"),
  );
}
watch(
  () => [active("weather"), props.obs.siteLat, props.obs.siteLng, props.demo],
  () => load("weather", { lat: props.obs.siteLat, lng: props.obs.siteLng }),
  { immediate: true },
);
watch(
  () => [active("imagery"), date.value],
  () => {
    failedImage.value = false;
    load("imagery", { date: date.value });
  },
  { immediate: true },
);
watch(
  () => [active("iss"), props.demo],
  () => load("iss", {}),
  { immediate: true },
);
watch(iss, async (v) => {
  record.value = null;
  track.value = [];
  if (!v?.data) return;
  const module = await import("../services/orbit.js");
  if (iss.value !== v) return;
  orbit.value = module;
  record.value = module.recordFor(v.data.omm);
});
function calculateTrack() {
  if (record.value)
    track.value = orbit.value.orbitTrack(record.value, displayTime());
}
function calculatePass() {
  pass.value = record.value
    ? orbit.value.nextPass(
        record.value,
        displayTime(),
        props.obs.siteLat,
        props.obs.siteLng,
      )
    : null;
}
watch([record, () => props.obs.siteLat, () => props.obs.siteLng], () => {
  calculatePass();
  calculateTrack();
});
const frame = computed(() => {
  const points = [];
  if (record.value) {
    const p = orbit.value.orbitPosition(record.value, displayTime());
    if (p)
      points.push({
        coordinates: [p.lng, p.lat],
        kind: "iss",
        label: "EEI · posición estimada",
        color: "#f7e2a0",
        radius: 0.65,
        altitude: p.km / 6371,
      });
  }
  return {
    points,
    tracks: track.value.length ? [{ coords: track.value }] : [],
    imagery: failedImage.value ? null : imagery.value?.data || null,
  };
});
watch(frame, (f) => emit("render", f), { immediate: true });
const local = (d) => new Date(d).toLocaleString("es-CL");
const status = (k) =>
  errors[k].value ||
  {
    fresh: "Actualizado",
    stale: "Desactualizado",
    unavailable: "Indisponible",
  }[responses[k].value?.meta.status] ||
  "Cargando…";
let tick;
onMounted(() => {
  let ticks = 0;
  tick = setInterval(() => {
    clock.value = Date.now();
    ticks++;
    if (ticks % 120 === 0) {
      calculateTrack();
      calculatePass();
    }
    if (ticks % 900 === 0) {
      if (active("iss")) load("iss", {}, false);
      if (active("weather"))
        load(
          "weather",
          { lat: props.obs.siteLat, lng: props.obs.siteLng },
          false,
        );
    }
  }, 1000);
});
onBeforeUnmount(() => {
  clearInterval(tick);
  Object.values(requests).forEach((r) => r.cancel());
});
</script>
<template>
  <div class="layer-info">
    <form
      v-if="active('weather') || active('iss')"
      class="site"
      @submit.prevent="applySite"
    >
      <h2>Punto de observación</h2>
      <div class="row">
        <label
          >Latitud<input
            type="number"
            v-model.number="lat"
            min="-90"
            max="90"
            step="any"
            required /></label
        ><label
          >Longitud<input
            type="number"
            v-model.number="lng"
            min="-180"
            max="180"
            step="any"
            required /></label
        ><button>Aplicar</button>
      </div>
    </form>
    <section v-if="active('weather')">
      <h2>Pronóstico</h2>
      <small
        ><a href="https://open-meteo.com/en/docs" target="_blank" rel="noopener"
          >Open-Meteo</a
        >
        · {{ status("weather") }}</small
      ><template v-if="weather?.data"
        ><small
          >{{ weather.data.lat }}°, {{ weather.data.lng }}° · hora local</small
        >
        <table>
          <thead>
            <tr>
              <th>Hora</th>
              <th>°C</th>
              <th>mm</th>
              <th>km/h</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="h in weather.data.hours.slice(0, 6)" :key="h.time">
              <td>
                {{
                  new Date(h.time).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })
                }}
              </td>
              <td>{{ h.temperature }}</td>
              <td>{{ h.rain }}</td>
              <td>{{ h.wind }}</td>
            </tr>
          </tbody>
        </table></template
      ><small v-if="weather?.meta.fetched_at"
        >Consulta {{ local(weather.meta.fetched_at) }}</small
      >
    </section>
    <section v-if="active('imagery')">
      <h2>Imagen de la Tierra</h2>
      <label
        >Fecha solicitada<input
          type="date"
          :value="date"
          @change="$emit('date', $event.target.value)" /></label
      ><small
        ><a
          href="https://nasa-gibs.github.io/gibs-api-docs/"
          target="_blank"
          rel="noopener"
          >NASA GIBS</a
        >
        · MODIS Terra · {{ status("imagery") }}</small
      >
      <p v-if="failedImage">Teselas indisponibles. Mostrando mapa base.</p>
      <p v-else-if="imagery?.data">Captura {{ imagery.data.served_date }}</p>
      <small v-if="imagery?.meta.fetched_at"
        >Catálogo {{ local(imagery.meta.fetched_at) }}</small
      >
    </section>
    <section v-if="active('iss')">
      <h2>Estación Espacial Internacional</h2>
      <small
        ><a
          href="https://celestrak.org/NORAD/elements/"
          target="_blank"
          rel="noopener"
          >CelesTrak</a
        >
        · posición estimada · {{ status("iss") }}</small
      ><template v-if="iss?.data"
        ><p>
          {{ pass?.ongoing ? "Paso en curso" : "Próximo paso a 10°" }} ·
          {{ pass ? local(pass.time) : "Sin paso en 48 h" }}
        </p>
        <small>Época {{ local(iss.data.epoch) }} · hora local</small
        ><small>Consulta {{ local(iss.meta.fetched_at) }}</small></template
      >
    </section>
    <section v-if="active('aircraft')">
      <h2>Aviones · Simulación</h2>
      <p v-if="aviationError" role="status">{{ aviationError }}</p>
      <template v-if="aviationMeta">
        <small
          >{{ fleet.length }} vuelos en la región ·
          {{ local(aviationMeta.simulated_at) }} · hora local</small
        >
        <label v-if="fleet.length"
          >Seleccionar vuelo<select
            :value="flight"
            @change="$emit('flight', $event.target.value)"
          >
            <option value="">Elegir avión</option>
            <option v-for="f in fleet" :key="f.id" :value="f.id">
              {{ f.id }} · {{ f.heading_deg.toFixed(0) }}° ·
              {{ f.altitude_m }} m
            </option>
          </select></label
        >
        <small class="trail-key">Estela de hasta 45 minutos simulados</small>
        <button
          v-if="fleet.some((f) => f.id === flight)"
          @click="$emit('focusFlight')"
        >
          Enfocar vuelo
        </button> </template
      ><small v-else-if="!aviationError">Cargando vuelos…</small>
    </section>
  </div>
</template>
