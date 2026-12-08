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
import {
  altitudeBands,
  altitudeColor,
  fleetSummary,
  flightLabel,
  toFeet,
} from "../services/aircraft.js";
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
const liveFleet = computed(() => props.aviationMeta?.mode === "live"),
  fleetStats = computed(() => fleetSummary(props.fleet || [])),
  legend =
    "linear-gradient(90deg," +
    altitudeBands.map((m) => altitudeColor(m)).join(",") +
    ")";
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
  track = shallowRef(null),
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
  track.value = null;
  if (!v?.data) return;
  const module = await import("../services/orbit.js");
  if (iss.value !== v) return;
  orbit.value = module;
  record.value = module.recordFor(v.data.omm);
});
function calculateTrack() {
  if (record.value)
    track.value = orbit.value.orbitTracks(record.value, displayTime());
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
const issNow = computed(() =>
  record.value
    ? orbit.value.telemetry(record.value, displayTime(), {
        lat: props.obs.siteLat,
        lng: props.obs.siteLng,
      })
    : null,
);
const frame = computed(() => {
  const points = [],
    tracks = [],
    t = issNow.value;
  if (t) {
    points.push({
      coordinates: [t.lng, t.lat],
      kind: "iss",
      label: "EEI · posición estimada",
      color: t.sunlit ? "#f7e2a0" : "#8aa3d6",
      radius: 0.65,
      altitude: t.km / 6371,
    });
    // El círculo de visibilidad marca dónde la estación está sobre el horizonte.
    tracks.push({
      coords: orbit.value.footprint(t.lat, t.lng, t.km).coords,
      color: "#f7e2a0aa",
      stroke: 0.3,
    });
  }
  if (track.value) {
    tracks.push({
      coords: track.value.past,
      color: "#b6e7ef55",
      stroke: 0.4,
    });
    tracks.push({ coords: track.value.future });
  }
  return {
    points,
    tracks,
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
const aviationStatus = computed(
  () =>
    ({ fresh: "Actualizado", stale: "Desactualizado" })[
      props.aviationMeta?.status
    ] || "Sin datos",
);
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
        <dl v-if="issNow" class="telemetry">
          <dt>Iluminación</dt>
          <dd>
            {{ issNow.sunlit ? "Bajo el Sol" : "En la sombra de la Tierra" }}
          </dd>
          <dt>Posición</dt>
          <dd>
            {{ Math.abs(issNow.lat).toFixed(2) }}°{{
              issNow.lat < 0 ? "S" : "N"
            }}
            {{ Math.abs(issNow.lng).toFixed(2) }}°{{
              issNow.lng < 0 ? "O" : "E"
            }}
          </dd>
          <dt>Altitud</dt>
          <dd>{{ issNow.km.toFixed(0) }} km</dd>
          <dt>Velocidad</dt>
          <dd>
            {{ Math.round(issNow.speedKmh).toLocaleString("es-CL") }} km/h ·
            {{ (issNow.speedKmh / 3600).toFixed(2) }} km/s
          </dd>
          <dt>Periodo</dt>
          <dd>{{ issNow.periodMin.toFixed(1) }} min</dd>
          <dt>Inclinación</dt>
          <dd>{{ issNow.inclinationDeg.toFixed(2) }}°</dd>
          <dt>Perigeo / apogeo</dt>
          <dd>
            {{ issNow.perigeeKm.toFixed(0) }} /
            {{ issNow.apogeeKm.toFixed(0) }} km
          </dd>
          <dt>Desde tu sitio</dt>
          <dd>
            {{
              issNow.elevationDeg > 0
                ? "Sobre el horizonte · " +
                  issNow.elevationDeg.toFixed(0) +
                  "° de elevación"
                : "Bajo el horizonte · " +
                  Math.abs(issNow.elevationDeg).toFixed(0) +
                  "°"
            }}
          </dd>
          <dt>Distancia</dt>
          <dd>{{ Math.round(issNow.rangeKm).toLocaleString("es-CL") }} km</dd>
        </dl>
        <small class="trail-key"
          >Línea clara: próxima órbita (≈92 min). Línea tenue: 45 min previos.
          Círculo: zona desde donde se ve sobre el horizonte.</small
        >
        <small>Época {{ local(iss.data.epoch) }} · hora local</small
        ><small>Consulta {{ local(iss.meta.fetched_at) }}</small></template
      >
    </section>
    <section v-if="active('aircraft')" class="aviation">
      <h2>Aviones · {{ liveFleet ? "En vivo" : "Simulación" }}</h2>
      <p v-if="aviationError" role="status">{{ aviationError }}</p>
      <template v-if="aviationMeta">
        <small v-if="liveFleet"
          >ADS-B comunitario ·
          <a href="https://adsb.fi" target="_blank" rel="noopener">{{
            aviationMeta.source
          }}</a>
          · {{ aviationStatus }}</small
        >
        <small v-else
          >Sin tráfico real disponible ·
          {{ local(aviationMeta.simulated_at) }} · hora local</small
        >
        <small
          >{{ fleet.length }} vuelos en la región{{
            liveFleet ? " · actualiza cada 10 s" : ""
          }}</small
        >
        <p v-if="aviationMeta.partial" role="status">
          Región muy amplia: solo se ve el tráfico del centro. Acércate para
          verlo completo.
        </p>
        <dl v-if="fleetStats" class="fleet-stats">
          <dt>Altitud media</dt>
          <dd>
            {{ fleetStats.averageAltitude.toLocaleString("es-CL") }} m ·
            {{ toFeet(fleetStats.averageAltitude).toLocaleString("es-CL") }} ft
          </dd>
          <dt>Más alto</dt>
          <dd>
            <button
              class="link"
              @click="$emit('flight', fleetStats.highest.id)"
            >
              {{ flightLabel(fleetStats.highest) }}
            </button>
            · {{ fleetStats.highest.altitude_m.toLocaleString("es-CL") }} m
          </dd>
          <template v-if="fleetStats.fastest">
            <dt>Más rápido</dt>
            <dd>
              <button
                class="link"
                @click="$emit('flight', fleetStats.fastest.id)"
              >
                {{ flightLabel(fleetStats.fastest) }}
              </button>
              · {{ fleetStats.fastest.speed_kmh.toLocaleString("es-CL") }} km/h
            </dd>
          </template>
          <template v-if="fleetStats.emergencies.length">
            <dt>Emergencias</dt>
            <dd class="alert">
              <button
                v-for="f in fleetStats.emergencies"
                :key="f.id"
                class="link"
                @click="$emit('flight', f.id)"
              >
                {{ flightLabel(f) }}
              </button>
            </dd>
          </template>
        </dl>
        <div class="altitude-legend" aria-label="Color según altitud">
          <i :style="{ background: legend }"></i>
          <span>0</span><span>3</span><span>6</span><span>9</span
          ><span>12+ km</span>
        </div>
        <label v-if="fleet.length"
          >Seleccionar vuelo<select
            :value="flight"
            @change="$emit('flight', $event.target.value)"
          >
            <option value="">Elegir avión</option>
            <option v-for="f in fleet" :key="f.id" :value="f.id">
              {{ flightLabel(f) }}{{ f.type ? " · " + f.type : "" }} ·
              {{ (f.altitude_m / 1000).toFixed(1) }} km
            </option>
          </select></label
        >
        <small class="trail-key">{{
          liveFleet
            ? "Estela desde que el vuelo entró en tu vista (hasta 45 minutos)"
            : "Estela de hasta 45 minutos simulados"
        }}</small>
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
<style scoped>
.telemetry {
.fleet-stats {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 2px 10px;
  margin: 0.5rem 0;
  font-size: 0.84rem;
}
.telemetry dt {
  color: var(--muted);
}
.telemetry dd {
.fleet-stats dt {
  color: var(--muted);
}
.fleet-stats dd {
  margin: 0;
  text-align: right;
  font-variant-numeric: tabular-nums;
}
.fleet-stats dd.alert {
  color: #ff9d9d;
}
.link {
  border: 0;
  background: none;
  padding: 0;
  color: #9fd9d0;
  text-decoration: underline;
  cursor: pointer;
}
.altitude-legend {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  margin: 0.5rem 0;
  font-size: 0.7rem;
  color: var(--muted);
}
.altitude-legend i {
  grid-column: 1 / -1;
  height: 6px;
  border-radius: 3px;
  margin-bottom: 2px;
}
.altitude-legend span:last-child {
  text-align: right;
}
</style>
