<script setup>
import { onMounted, onBeforeUnmount, ref, shallowRef, watch } from "vue";
import { addCelestialSky } from "../services/celestialSky.js";
import { addEarthquakeMarkers } from "../services/earthquakeMarkers.js";
import AircraftOverlay from "./AircraftOverlay.vue";
import Globe from "globe.gl";
const props = defineProps({
  countries: Array,
  markers: Array,
  observation: Object,
  points: Array,
  flights: Array,
  flight: String,
  aviation: Boolean,
  received: Number,
  tracks: Array,
  imagery: Object,
  command: Object,
});
const emit = defineEmits([
  "country",
  "event",
  "flight",
  "ocean",
  "camera",
  "pause",
  "cluster",
  "imageryError",
]);
const el = ref(),
  problem = ref("");
const ready = shallowRef(null);
let sky,
  epicenters,
  globe,
  resize,
  timer,
  live = true;
const textLabel = (value) => {
  const node = document.createElement("span");
  node.textContent = value;
  return node;
};
function paint() {
  if (!globe) return;
  globe.pointsData(props.points).pathsData(props.tracks);
}
function highlight() {
  globe?.polygonCapColor((f) =>
    f.id === props.observation.country
      ? "rgba(191,141,255,.40)"
      : "rgba(130,128,185,.025)",
  );
}
function cameraEnd() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (globe && !props.observation.rotating)
      emit("camera", globe.pointOfView());
  }, 150);
}
function pause() {
  emit("pause");
}
function go(camera, ms = 650) {
  globe?.pointOfView(
    camera,
    matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : ms,
  );
}
let imageGeneration = 0;
async function loadImagery() {
  const generation = ++imageGeneration;
  if (!globe) return;
  globe.globeTileEngineUrl(null).globeTileEngineClearCache();
  const d = props.imagery;
  if (!d) return;
  if (d.demo_texture) {
    globe.globeImageUrl(d.demo_texture);
    return;
  }
  const tile = (x, y, z) =>
    d.template.replace("{z}", z).replace("{x}", x).replace("{y}", y);
  try {
    const probe = new Image();
    probe.crossOrigin = "anonymous";
    probe.src = tile(0, 0, 0);
    await probe.decode();
    if (live && generation === imageGeneration)
      globe.globeTileEngineMaxLevel(d.max_level).globeTileEngineUrl(tile);
  } catch {
    if (live && generation === imageGeneration) emit("imageryError");
  }
}
watch(
  () => props.imagery,
  () => {
    globe?.globeImageUrl("/maps/earth.jpg");
    loadImagery();
  },
);
watch(
  () => props.markers,
  (data) => epicenters?.update(data),
);
watch(() => props.points, paint);
watch(() => props.tracks, paint);
watch(() => props.observation.country, highlight);
watch(
  () => props.countries,
  (v) => globe?.polygonsData(v),
);
watch(
  () => props.observation.rotating,
  (v) => {
    if (globe) globe.controls().autoRotate = v;
  },
);
watch(
  () => props.command,
  (v) => {
    if (v) go(v);
  },
);
onMounted(() => {
  try {
    globe = new Globe(el.value, { animateIn: false })
      .backgroundColor("rgba(0,0,0,0)")
      .globeImageUrl("/maps/earth.jpg")
      .atmosphereColor("#9982e8")
      .atmosphereAltitude(0.135)
      .polygonsData(props.countries)
      .polygonAltitude(0.001)
      .polygonSideColor(() => "transparent")
      .polygonStrokeColor(() => "rgba(211,218,240,.25)")
      .polygonLabel((f) => textLabel(f.properties.name))
      .onPolygonClick((f, e, p) => {
        if (!e.auraMarker) emit("country", f, p);
      })
      .onGlobeClick((p, e) => {
        if (!e.auraMarker) emit("ocean");
      })
      .pointLat((d) => d.coordinates[1])
      .pointLng((d) => d.coordinates[0])
      .pointRadius((d) => d.radius)
      .pointAltitude((d) => d.altitude || 0.008)
      .pointColor((d) => d.color)
      .pointsTransitionDuration(0)
      .pointLabel((d) => textLabel(d.label))
      .onPointClick((d, e) => {
        if (e.auraMarker) return;
        if (d.kind === "cluster") emit("cluster", d);
        if (d.kind === "quake") emit("event", d.id);
      })
      .pathPoints((d) => d.coords)
      .pathPointLat((p) => p[0])
      .pathPointLng((p) => p[1])
      .pathPointAlt((p) => p[2])
      .pathColor(() => "#b6e7ef")
      .pathStroke(0.55)
      .pathTransitionDuration(0);
    globe.controls().autoRotate = props.observation.rotating;
    globe.controls().autoRotateSpeed = 0.55;
    globe.controls().addEventListener("start", pause);
    globe.controls().addEventListener("end", cameraEnd);
    globe.onZoom(cameraEnd);
    resize = new ResizeObserver(() => {
      if (globe)
        globe.width(el.value.clientWidth).height(el.value.clientHeight);
    });
    resize.observe(el.value);
    const { lat, lng, altitude } = props.observation;
    go({ lat, lng, altitude }, 0);
    sky = addCelestialSky(globe.scene());
    epicenters = addEarthquakeMarkers(globe, el.value, (id) =>
      emit("event", id),
    );
    epicenters.update(props.markers);
    ready.value = globe;
    highlight();
    paint();
    loadImagery();
  } catch (error) {
    console.error("Globo", error);
    problem.value =
      "El globo necesita WebGL. Puedes explorar el radar con los controles.";
  }
});
onBeforeUnmount(() => {
  live = false;
  sky?.();
  epicenters?.dispose();
  resize?.disconnect();
  clearTimeout(timer);
  if (globe) {
    globe.controls().removeEventListener("start", pause);
    globe.controls().removeEventListener("end", cameraEnd);
    const renderer = globe.renderer();
    globe.controls().dispose();
    globe._destructor();
    renderer.dispose();
    renderer.forceContextLoss();
    globe = null;
  }
});
</script>
<template>
  <div>
    <div ref="el" class="globe" :data-epicenters="markers?.length || 0"></div>
    <AircraftOverlay
      v-if="aviation && ready"
      :globe="ready"
      :flights="flights"
      :selected="flight"
      :received="received"
      @select="(id) => $emit('flight', id)"
    />
    <p v-if="problem" class="notice">{{ problem }}</p>
  </div>
</template>
