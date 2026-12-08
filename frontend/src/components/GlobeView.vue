<script setup>
import { onMounted, onBeforeUnmount, ref, shallowRef, watch } from "vue";
import { addCelestialSky } from "../services/celestialSky.js";
import { equatorialToGlobe } from "../services/sun.js";
import { addEarthquakeMarkers } from "../services/earthquakeMarkers.js";
import { addEarthSurface } from "../services/earthSurface.js";
import { addImageryBlend, compositeOverBase } from "../services/nasaImagery.js";
import { bleedCanvas, bleedFov } from "../services/bleed.js";
// Campo de visión por defecto de globe.gl, que define el encuadre de cada altitud.
const GLOBE_FOV = 50;
import AircraftOverlay from "./AircraftOverlay.vue";
import Globe from "globe.gl";
import { MeshBasicMaterial } from "three";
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
  time: Date,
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
  host = ref(),
  problem = ref("");
const ready = shallowRef(null);
let sky,
  epicenters,
  surface,
  blend,
  compositeUrl = null,
  globe,
  resize,
  timer,
  hovered = null,
  live = true;
const reducedMotion = () =>
  matchMedia("(prefers-reduced-motion: reduce)").matches;
const textLabel = (value) => {
  const node = document.createElement("span");
  node.textContent = value;
  return node;
};
function paint() {
  if (!globe) return;
  globe.pointsData(props.points).pathsData(props.tracks);
}
// Tapas sin iluminación: con el Sol real, un material Lambert lavaría el color del país.
// La mezcla ocurre en espacio lineal (antes de OutputPass): sobre tierra oscura, un alfa
// de 0,02 ya aclara unos 15 niveles sRGB, por eso las opacidades son tan bajas.
const veil = (color, opacity) =>
  new MeshBasicMaterial({
    color,
    opacity,
    transparent: true,
    depthWrite: false,
  });
const caps = {
  none: veil(0x000000, 0),
  hover: veil(0xffffff, 0.006),
  selected: veil(0xffe6c0, 0.025),
  side: veil(0xffe6c0, 0.01),
};
// Todos los países muestran solo su borde. El país en hover o seleccionado eleva su tapa.
function highlight() {
  const selected = (f) => f.id === props.observation.country;
  const lifted = (f) => f === hovered || selected(f);
  globe
    ?.polygonAltitude((f) => (lifted(f) ? 0.01 : 0.001))
    .polygonCapMaterial((f) =>
      selected(f) ? caps.selected : f === hovered ? caps.hover : caps.none,
    )
    .polygonSideMaterial((f) => (lifted(f) ? caps.side : caps.none))
    .polygonStrokeColor((f) =>
      lifted(f) ? "rgba(255,244,222,.92)" : "rgba(222,234,255,.5)",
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
  globe?.pointOfView(camera, reducedMotion() ? 0 : ms);
}
let imageGeneration = 0;
async function loadImagery() {
  const generation = ++imageGeneration;
  if (!globe) return;
  globe.globeTileEngineUrl(null).globeTileEngineClearCache();
  const d = props.imagery;
  if (!d) return;
  if (d.demo_texture) {
    // La captura trae negro donde no hay datos: se compone sobre el mapa base.
    const url = await compositeOverBase(
      "/maps/earth.jpg",
      d.demo_texture,
    ).catch(() => null);
    if (!live || generation !== imageGeneration) {
      if (url) URL.revokeObjectURL(url);
      return;
    }
    if (compositeUrl) URL.revokeObjectURL(compositeUrl);
    compositeUrl = url;
    globe.globeImageUrl(url || d.demo_texture);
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
  () => props.time,
  (t) => {
    if (!t) return;
    surface?.setTime(t);
    sky?.setFrame(equatorialToGlobe(t));
  },
);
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
      .atmosphereColor("#7fb2ff")
      .atmosphereAltitude(0.12)
      .polygonsData(props.countries)
      .polygonsTransitionDuration(reducedMotion() ? 0 : 320)
      .polygonLabel((f) => textLabel(f.properties.name))
      .onPolygonHover((f) => {
        hovered = f;
        highlight();
      })
      .onPolygonClick((f, e, p) => {
        if (!e.auraMarker) emit("country", f, p);
      })
      .onGlobeClick((p, e) => {
        if (!e.auraMarker) emit("ocean");
      })
      .pointLat((d) => d.coordinates[1])
      .pointLng((d) => d.coordinates[0])
      .pointRadius((d) => d.radius)
      .pointAltitude((d) => d.altitude || 0.012)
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
      .pathColor((d) => d.color || "#b6e7ef")
      .pathStroke((d) => d.stroke || 0.55)
      .pathTransitionDuration(0);
    globe.controls().autoRotate = props.observation.rotating;
    globe.controls().autoRotateSpeed = 0.55;
    globe.controls().addEventListener("start", pause);
    globe.controls().addEventListener("end", cameraEnd);
    globe.onZoom(cameraEnd);
    resize = bleedCanvas(host.value, (view) => {
      if (!globe) return;
      globe
        .width(view.width)
        .height(view.height)
        .globeOffset([view.dx, view.dy]);
      const camera = globe.camera();
      camera.fov = bleedFov(GLOBE_FOV, view);
      camera.updateProjectionMatrix();
    });
    const { lat, lng, altitude } = props.observation;
    go({ lat, lng, altitude }, 0);
    surface = addEarthSurface(globe);
    blend = addImageryBlend(globe);
    if (props.time) surface.setTime(props.time);
    sky = addCelestialSky(globe.scene(), {
      pixelRatio: globe.renderer().getPixelRatio(),
    });
    // El cielo gira con el tiempo sidéreo, coherente con la posición del Sol.
    sky.setFrame(equatorialToGlobe(props.time || new Date()));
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
  sky?.dispose();
  epicenters?.dispose();
  surface?.dispose();
  blend?.dispose();
  if (compositeUrl) URL.revokeObjectURL(compositeUrl);
  for (const material of Object.values(caps)) material.dispose();
  resize?.();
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
    <div ref="host" class="scene">
      <div ref="el" class="globe" :data-epicenters="markers?.length || 0"></div>
      <AircraftOverlay
        v-if="aviation && ready"
        :globe="ready"
        :flights="flights"
        :selected="flight"
        :received="received"
        @select="(id) => $emit('flight', id)"
      />
    </div>
    <p v-if="problem" class="notice">{{ problem }}</p>
  </div>
</template>
