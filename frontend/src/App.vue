<script setup>
import {
  ref,
  reactive,
  computed,
  watch,
  onMounted,
  onBeforeUnmount,
  defineAsyncComponent,
  shallowRef,
} from "vue";
import ControlPanel from "./components/ControlPanel.vue";
import { api, latestRequest } from "./services/api.js";
import {
  readObservation,
  encodeObservation,
  countryCamera,
  viewportBox,
  layerNames,
} from "./services/observation.js";
const GlobeView = defineAsyncComponent(
  () => import("./components/GlobeView.vue"),
);
const SolarView = defineAsyncComponent(
  () => import("./components/SolarView.vue"),
);
const LayersPanel = defineAsyncComponent(
  () => import("./components/LayersPanel.vue"),
);
const obs = reactive(readObservation(location.search));
if (
  !new URLSearchParams(location.search).has("rotate") &&
  matchMedia("(prefers-reduced-motion: reduce)").matches
)
  obs.rotating = false;
const countries = shallowRef([]),
  result = shallowRef(null),
  detail = ref(null),
  command = ref(null);
const extras = shallowRef({ points: [], tracks: [], imagery: null }),
  busy = ref(false),
  error = ref(""),
  query = ref(""),
  panel = ref(true);
const box = ref(viewportBox(obs)),
  radarRequest = latestRequest(),
  detailRequest = latestRequest();
const catalogueRequest = latestRequest(),
  now = ref(new Date()),
  demo = ref(false);
let timer;
const imageFailure = ref(0);
const currentCountry = computed(() =>
  countries.value.find((f) => f.id === obs.country),
);
const active = (name) => obs.layers.includes(name);
const mapPoints = computed(() => {
  let quakes = [];
  if (active("earthquakes") && result.value) {
    const { events, clusters } = result.value.data;
    quakes = clusters
      ? clusters.map((d) => ({
          ...d,
          kind: d.id ? "quake" : "cluster",
          label: d.count + " · Sismos",
          radius: Math.min(2, 0.32 + Math.log2(d.count) * 0.22),
          color: "#ff865f",
        }))
      : events.map((e) => ({
          ...e,
          kind: "quake",
          label: "M " + e.magnitude + " · " + e.place,
          radius: 0.3,
          color: "#ff865f",
        }));
    if (detail.value)
      quakes = [
        ...quakes.filter((p) => p.id !== detail.value.id),
        {
          ...detail.value,
          label: detail.value.place,
          kind: "quake",
          color: "#ffdb86",
          radius: 0.65,
        },
      ];
  }
  return [...quakes, ...extras.value.points];
});
const mapTracks = computed(() => extras.value.tracks);
function focus(cam) {
  obs.rotating = false;
  Object.assign(obs, cam);
  box.value = viewportBox(cam);
  command.value = { ...cam };
}
function setSite(p) {
  obs.siteLat = +p.lat.toFixed(3);
  obs.siteLng = +p.lng.toFixed(3);
}
function selectCountry(f, p) {
  if (!f) return;
  obs.country = f.id;
  query.value = f.properties.name;
  const cam = countryCamera(f);
  setSite(p || cam);
  focus(cam);
  selectEvent("");
}
function search() {
  const value = query.value.trim().toLocaleLowerCase();
  const f = countries.value.find(
    (f) =>
      f.properties.name.toLocaleLowerCase() === value ||
      f.id.toLowerCase() === value,
  );
  if (f) selectCountry(f);
}
function globalView() {
  obs.country = "";
  query.value = "";
  selectEvent("");
  focus({ lat: 8, lng: -30, altitude: 2.3 });
}
function setCamera(cam) {
  for (const key of ["lat", "lng", "altitude"]) obs[key] = +cam[key].toFixed(3);
  box.value = viewportBox(cam);
}
function changeDays(d) {
  obs.days = d;
  obs.from = "";
  obs.to = "";
}
function selectEvent(id) {
  obs.event = id;
}
function toggle(k) {
  obs.layers = active(k)
    ? obs.layers.filter((x) => x !== k)
    : [...obs.layers, k];
}
function parameters() {
  const end = obs.to ? new Date(obs.to) : now.value;
  return {
    from: obs.from || new Date(+end - obs.days * 86400000).toISOString(),
    to: end.toISOString(),
    min_mag: obs.mag,
    country: obs.country,
    bbox: obs.country ? "" : box.value,
    view: !obs.country && obs.altitude > 1.35 ? "clusters" : "points",
    limit: 150,
  };
}
function refresh(more = false) {
  if (obs.scene !== "earth" || !active("earthquakes")) {
    radarRequest.cancel();
    busy.value = false;
    return;
  }
  const args = parameters();
  if (more) args.cursor = result.value?.meta.next_cursor;
  busy.value = true;
  error.value = "";
  radarRequest.run(
    (s) => api("layers/earthquakes", args, s),
    (r) => {
      if (more) r.data.events = [...result.value.data.events, ...r.data.events];
      result.value = r;
      busy.value = false;
    },
    () => {
      busy.value = false;
      error.value = "El radar no pudo actualizar esta consulta.";
    },
  );
}
watch(
  () => [
    obs.scene,
    obs.country,
    obs.days,
    obs.mag,
    obs.from,
    obs.to,
    active("earthquakes"),
    obs.country ? "" : box.value,
    obs.altitude > 1.35,
  ],
  () => {
    result.value = null;
    refresh();
  },
);
watch(
  () => obs.event,
  (id) => {
    detail.value = null;
    detailRequest.cancel();
    if (id)
      detailRequest.run(
        (s) => api("layers/earthquakes/" + encodeURIComponent(id), {}, s),
        (r) => (detail.value = r.data),
        () => {
          error.value = "Ficha no disponible.";
        },
      );
  },
  { immediate: true },
);
watch(obs, () => {
  history.replaceState(null, "", "?" + encodeObservation(obs));
}, { deep: true });
onMounted(async () => {
  catalogueRequest.run(
    async (s) => {
      const [catalog, context] = await Promise.all([
        api("countries", {}, s),
        api("context", {}, s),
      ]);
      return { catalog, context };
    },
    ({ catalog, context }) => {
      countries.value = catalog.data;
      demo.value = context.demo;
      now.value = new Date(context.now);
      if (currentCountry.value) {
        query.value = currentCountry.value.properties.name;
        if (!new URLSearchParams(location.search).has("altitude"))
          focus(countryCamera(currentCountry.value));
      }
      refresh();
    },
    () => {
      error.value = "No se pudo cargar el catálogo.";
    },
  );
  timer = setInterval(() => {
    if (!demo.value) now.value = new Date();
    refresh();
  }, 180000);
});
onBeforeUnmount(() => {
  clearInterval(timer);
  for (const r of [radarRequest, detailRequest, catalogueRequest]) r.cancel();
});
</script>
<template>
  <main class="observatory">
    <header>
      <div class="brand"><i></i>AURA<span>PULSE</span></div>
      <nav aria-label="Escena">
        <button
          :aria-pressed="obs.scene === 'earth'"
          @click="obs.scene = 'earth'"
        >
          Tierra</button
        ><button
          :aria-pressed="obs.scene === 'solar'"
          @click="obs.scene = 'solar'"
        >
          Sistema Solar
        </button>
      </nav>
      <span class="context">{{ demo ? "Demostración" : "Observatorio" }}</span>
    </header>
    <template v-if="obs.scene === 'earth'"
      ><div class="earth-layout">
        <aside v-show="panel">
          <h1>{{ currentCountry?.properties.name || "Explorar la Tierra" }}</h1>
          <form @submit.prevent="search" class="search">
            <label for="country">Buscar país</label>
            <div class="row">
              <input
                list="country-list"
                id="country"
                v-model="query"
                @change="search"
                placeholder="Nombre o código"
              /><button>Ir</button>
            </div>
            <datalist id="country-list">
              <option
                v-for="c in countries"
                :key="c.id"
                :value="c.properties.name"
              />
            </datalist>
          </form>
          <section>
            <h2>Capas terrestres</h2>
            <div class="chips">
              <button
                v-for="(name, i) in [
                  'Sismos',
                  'Clima',
                  'Imagen NASA',
                  'EEI',
                  'Aviones',
                ]"
                :key="name"
                :aria-pressed="active(layerNames[i])"
                @click="toggle(layerNames[i])"
              >
                {{ name }}
              </button>
            </div>
          </section>
          <ControlPanel
            v-if="active('earthquakes')"
            :obs="obs"
            :result="result"
            :detail="detail"
            :busy="busy"
            :error="error"
            @range="changeDays"
            @bin="
              (b) => {
                obs.from = b.from;
                obs.to = b.to;
              }
            "
            @mag="(m) => (obs.mag = m)"
            @event="selectEvent"
            @clear="selectEvent('')"
            @more="refresh(true)"
            @refresh="refresh()"
          />
          <LayersPanel
            :obs="obs"
            :bbox="box"
            :demo="demo"
            :reference="now"
            @site="setSite"
            @date="(d) => (obs.imageDate = d)"
            @render="(v) => (extras = v)"
            :imagery-failed="imageFailure"
          />
        </aside>
        <div class="stage">
          <GlobeView
            :countries="countries"
            :observation="obs"
            :points="mapPoints"
            :tracks="mapTracks"
            :imagery="extras.imagery"
            :command="command"
            @country="selectCountry"
            @site="setSite"
            @event="selectEvent"
            @cluster="
              (d) =>
                focus({
                  lat: d.coordinates[1],
                  lng: d.coordinates[0],
                  altitude: 0.55,
                })
            "
            @camera="setCamera"
            @pause="obs.rotating = false"
            @imagery-error="imageFailure++"
          />
          <div class="camera">
            <button @click="obs.rotating = !obs.rotating">
              {{ obs.rotating ? "Pausar giro" : "Reanudar giro" }}</button
            ><button @click="globalView">Vista global</button
            ><button @click="panel = !panel">
              {{ panel ? "Ocultar panel" : "Mostrar panel" }}
            </button>
          </div>
        </div>
      </div></template
    >
    <SolarView
      v-else
      :body="obs.body"
      :date="obs.solarDate"
      @body="(b) => (obs.body = b)"
      @date="(d) => (obs.solarDate = d)"
    />
  </main>
</template>
