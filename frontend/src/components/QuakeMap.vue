<script setup>
import { onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { api } from "../services/api.js";
import { mmiRoman } from "../services/quake.js";
import {
  MAP_LOCALE,
  TOGGLES,
  arrivalCamera,
  intensityLegend,
  quakeMapStyle,
  regionBox,
} from "../services/quakeMap.js";

// Mapa 3D de la zona del sismo. El globo sigue en globe.gl; este mapa se abre desde la ficha.
const props = defineProps({
  event: { type: Object, required: true },
  demo: Boolean,
});
const emit = defineEmits(["close"]);
const el = ref(),
  root = ref(),
  map = shallowRef(null),
  ready = ref(false),
  problem = ref(""),
  tilted = ref(true),
  narrow = ref(false),
  legend = ref([]),
  visible = ref(Object.fromEntries(TOGGLES.map((t) => [t.id, !t.off]))),
  // Foto del lugar (Wikimedia Commons, o Pexels/Unsplash de respaldo); no existe en demostración.
  photo = shallowRef(null),
  // Estado por capa: "cargando", "disponible", "vacía" o "indisponible".
  status = ref({}),
  faultCount = ref(0);
const reducedMotion = () =>
  matchMedia("(prefers-reduced-motion: reduce)").matches;
let controller, marker;

async function fetchLayers(ev) {
  controller?.abort();
  controller = new AbortController();
  const signal = controller.signal,
    [lng, lat] = ev.coordinates;
  status.value = Object.fromEntries(TOGGLES.map((t) => [t.id, "cargando"]));
  photo.value = null;
  const [imagery, faults, shakemap, photos] = await Promise.allSettled([
    props.demo
      ? Promise.resolve(null)
      : api("layers/imagery", { date: ev.occurred_at?.slice(0, 10) }, signal),
    api("layers/faults", { bbox: regionBox(lng, lat, 6).join(",") }, signal),
    // Los sismos demo son sintéticos: no tienen ShakeMap ni foto, no se piden.
    props.demo
      ? Promise.resolve(null)
      : api(
          "layers/earthquakes/" + encodeURIComponent(ev.id) + "/shakemap",
          {},
          signal,
        ),
    props.demo
      ? Promise.resolve(null)
      : api(
          "layers/earthquakes/" + encodeURIComponent(ev.id) + "/photo",
          {},
          signal,
        ),
  ]);
  if (signal.aborted) return null;
  const value = (r) => (r.status === "fulfilled" ? r.value : null);
  const contours = value(shakemap)?.data || null,
    faultData = value(faults)?.data || null,
    template = props.demo ? null : value(imagery)?.data?.template || null;
  faultCount.value = faultData?.features.length || 0;
  photo.value = value(photos)?.data?.photos?.[0] || null;
  legend.value = intensityLegend(contours);
  status.value = {
    satellite: "disponible",
    relief: "disponible",
    imagery: props.demo || template ? "disponible" : "indisponible",
    shakemap: !contours
      ? "indisponible"
      : contours.features.length
        ? "disponible"
        : "vacía",
    plates: "disponible",
    faults: !faultData
      ? "indisponible"
      : faultCount.value
        ? "disponible"
        : "vacía",
  };
  return { contours, faultData, template };
}

function applyVisibility() {
  const m = map.value;
  if (!m) return;
  for (const t of TOGGLES) {
    const on = visible.value[t.id];
    for (const id of t.layers)
      if (m.getLayer(id))
        m.setLayoutProperty(id, "visibility", on ? "visible" : "none");
    if (t.terrain)
      m.setTerrain(on ? { source: "terrain", exaggeration: 1.4 } : null);
  }
}

async function open(ev) {
  ready.value = false;
  problem.value = "";
  const data = await fetchLayers(ev);
  if (!data) return;
  const center = ev.coordinates.slice(0, 2);
  const style = quakeMapStyle({
    demo: props.demo,
    imagery: data.template,
    center,
    shakemap: data.contours,
    faults: data.faultData,
  });
  if (!map.value) {
    try {
      map.value = new maplibregl.Map({
        container: el.value,
        style,
        center,
        zoom: 2.4,
        pitch: 0,
        maxPitch: 75,
        // La atribución completa queda tras el botón (i) de MapLibre, sin tapar el mapa.
        attributionControl: { compact: true },
        locale: MAP_LOCALE,
        fadeDuration: reducedMotion() ? 0 : 300,
      });
    } catch (error) {
      console.error("Mapa", error);
      problem.value =
        "El mapa necesita WebGL. La ficha del sismo sigue disponible.";
      return;
    }
    // Acceso para las pruebas de navegador.
    el.value.auraMap = map.value;
    map.value.addControl(
      new maplibregl.NavigationControl({ visualizePitch: true }),
      "top-right",
    );
    map.value.addControl(new maplibregl.ScaleControl(), "bottom-left");
    await new Promise((resolve) => map.value.once("load", resolve));
    // MapLibre abre la atribución compacta al cargar y solo la pliega al arrastrar: en pantallas
    // estrechas tapa el mapa. Se pliega desde el inicio; el botón ⓘ la sigue mostrando entera.
    const credits = el.value.querySelector(".maplibregl-ctrl-attrib");
    credits?.classList.remove("maplibregl-compact-show");
    credits?.removeAttribute("open");
  } else {
    map.value.setStyle(style);
    await new Promise((resolve) => map.value.once("style.load", resolve));
  }
  const pin = document.createElement("div");
  pin.className = "quake-pin";
  pin.setAttribute("aria-label", "Epicentro");
  marker?.remove();
  marker = new maplibregl.Marker({ element: pin })
    .setLngLat(center)
    .addTo(map.value);
  applyVisibility();
  tilted.value = true;
  map.value.flyTo(arrivalCamera(center, ev.magnitude, reducedMotion()));
  map.value.once("idle", () => (ready.value = true));
}

function toggle(id) {
  visible.value = { ...visible.value, [id]: !visible.value[id] };
  applyVisibility();
}

function switchView() {
  tilted.value = !tilted.value;
  map.value?.easeTo({
    pitch: tilted.value ? 62 : 0,
    bearing: tilted.value ? -18 : 0,
    duration: reducedMotion() ? 0 : 900,
  });
}

function onKey(e) {
  if (e.key === "Escape") emit("close");
}

watch(
  () => props.event.id,
  () => open(props.event),
);
// Con teclado, al abrir el mapa el foco entra en él y al cerrarlo vuelve a quien lo abrió.
let opener = null;
onMounted(() => {
  narrow.value = el.value.clientWidth < 600;
  addEventListener("keydown", onKey);
  opener = document.activeElement;
  root.value.focus({ preventScroll: true });
  open(props.event);
});
onBeforeUnmount(() => {
  if (opener?.isConnected) opener.focus({ preventScroll: true });
  removeEventListener("keydown", onKey);
  controller?.abort();
  marker?.remove();
  map.value?.remove();
  map.value = null;
});
</script>
<template>
  <section
    ref="root"
    class="quake-map"
    tabindex="-1"
    aria-label="Mapa del sismo"
    :data-ready="ready ? 'true' : 'false'"
  >
    <div ref="el" class="quake-map-canvas"></div>
    <div class="quake-map-panel">
      <header>
        <strong>{{ event.place }}</strong>
        <span>M {{ event.magnitude ?? "sin determinar" }}</span>
      </header>
      <figure v-if="photo" class="quake-map-photo">
        <img
          :src="photo.url"
          :alt="photo.alt || event.place"
          loading="lazy"
          referrerpolicy="no-referrer"
        />
        <figcaption>
          Foto de
          <a
            :href="photo.author_url || photo.page_url"
            target="_blank"
            rel="noopener"
            >{{ photo.author || "autor desconocido" }}</a
          >
          en
          <a :href="photo.page_url" target="_blank" rel="noopener">{{
            photo.provider
          }}</a>
          <template v-if="photo.license">
            ·
            <a
              v-if="photo.license_url"
              :href="photo.license_url"
              target="_blank"
              rel="noopener license"
              >{{ photo.license }}</a><span v-else>{{ photo.license }}</span>
          </template>
          <span v-if="photo.distance_km != null">
            · a {{ photo.distance_km.toLocaleString("es-CL") }} km del
            epicentro</span
          >
        </figcaption>
      </figure>
      <div class="quake-map-actions">
        <button @click="switchView">
          {{ tilted ? "Vista cenital" : "Vista 3D" }}
        </button>
        <button @click="emit('close')">Volver al globo</button>
      </div>
      <!-- En pantallas estrechas las capas empiezan plegadas para no tapar el mapa. -->
      <details :open="!narrow">
        <summary>Capas del mapa</summary>
        <fieldset aria-label="Capas del mapa">
          <label v-for="t in TOGGLES" :key="t.id">
            <input
              type="checkbox"
              :checked="visible[t.id] && status[t.id] !== 'indisponible'"
              :disabled="status[t.id] === 'indisponible'"
              @change="toggle(t.id)"
            />
            {{ t.label }}
            <small
              v-if="status[t.id] && status[t.id] !== 'disponible'"
              :class="'state-' + status[t.id]"
              >{{
                status[t.id] === "vacía" && t.id === "shakemap"
                  ? "sin contornos publicados"
                  : status[t.id] === "indisponible" &&
                      t.id === "shakemap" &&
                      demo
                    ? "indisponible en demostración"
                    : status[t.id]
              }}</small
            >
            <small v-else-if="t.id === 'faults'">{{ faultCount }}</small>
          </label>
        </fieldset>
        <ol v-if="legend.length" class="mmi-legend" aria-label="Intensidad MMI">
          <li v-for="item in legend" :key="item.mmi">
            <i :style="{ background: item.color }"></i>{{ mmiRoman(item.mmi) }}
          </li>
        </ol>
      </details>
    </div>
    <p v-if="problem" class="notice">{{ problem }}</p>
  </section>
</template>
<style scoped>
.quake-map {
  position: absolute;
  inset: 0;
  z-index: 3;
  background: #0b1220;
}
.quake-map-canvas {
  position: absolute;
  inset: 0;
}
.quake-map-panel {
  position: absolute;
  top: 12px;
  left: 12px;
  z-index: 2;
  width: min(260px, calc(100% - 24px));
  padding: 12px 14px;
  background: #140e1ee8;
  border: 1px solid #6c477668;
  border-radius: 14px;
  font-size: 0.86rem;
}
.quake-map-panel header {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 8px;
}
.quake-map-panel summary {
  cursor: pointer;
  color: var(--muted);
  margin-top: 8px;
}
.quake-map-panel fieldset {
  margin: 6px 0 0;
  padding: 0;
  border: 0;
  display: grid;
  gap: 4px;
}
.quake-map-panel legend {
  color: var(--muted);
  margin-bottom: 4px;
}
.quake-map-panel label {
  display: flex;
  align-items: center;
  gap: 6px;
}
.quake-map-panel small {
  margin-left: auto;
  color: var(--muted);
}
.quake-map-panel small.state-indisponible {
  color: #e7a3a3;
}
.mmi-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 10px;
  margin: 8px 0 0;
  padding: 0;
  list-style: none;
}
.mmi-legend i {
  display: inline-block;
  width: 14px;
  height: 4px;
  margin-right: 4px;
  vertical-align: middle;
}
.quake-map-photo {
  margin: 0 0 8px;
}
.quake-map-photo img {
  display: block;
  width: 100%;
  aspect-ratio: 16 / 9;
  object-fit: cover;
  border-radius: 8px;
}
.quake-map-photo figcaption {
  margin-top: 4px;
  font-size: 0.72rem;
  color: var(--muted);
}
.quake-map-actions {
  display: flex;
  gap: 6px;
  margin-top: 10px;
}
:deep(.quake-pin) {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: #ff2d4f;
  border: 2px solid #fff;
  box-shadow: 0 0 0 6px #ff2d4f40;
}
</style>
