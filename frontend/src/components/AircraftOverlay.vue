<script setup>
import { onMounted, onBeforeUnmount, ref } from "vue";
import { Vector3 } from "three";
import { positionAt } from "../services/aircraft.js";
const props = defineProps({
  globe: [Function, Object],
  flights: Array,
  selected: String,
  received: Number,
});
const emit = defineEmits(["select"]);
const canvas = ref(null);
const world = new Vector3();
const rad = Math.PI / 180;
// Planform in screen pixels, nose pointing north. A dark stroke keeps the wings visible over bright terrain.
const silhouette = new Path2D(
  "M 0 -9 Q 1.5 -9 1.5 -6 L 1.6 -2.8 L 8 1.2 L 8 3 L 1.5 1.2 L 1.1 5.2 L 3.3 7 L 3.1 8 L 0 7 L -3.1 8 L -3.3 7 L -1.1 5.2 L -1.5 1.2 L -8 3 L -8 1.2 L -1.6 -2.8 L -1.5 -6 Q -1.5 -9 0 -9 Z",
);
let ctx,
  width,
  height,
  observer,
  raf,
  lastFrame = 0,
  targets = [],
  parent,
  down;
function project(lng, lat, altitude = 0) {
  const p = props.globe.getCoords(lat, lng, altitude);
  world.set(p.x, p.y, p.z);
  const camera = props.globe.camera();
  if (world.dot(camera.position) < props.globe.getGlobeRadius() ** 2)
    return null;
  world.project(camera);
  return [((world.x + 1) * width) / 2, ((1 - world.y) * height) / 2];
}
function drawFlight(f, stamp) {
  const latest = f.trail.at(-1);
  if (!latest) return;
  const t =
    latest.time - 10000 + Math.min(10000, Math.max(0, stamp - props.received));
  const [lng, lat] = positionAt(f, t);
  const a = f.altitude_m / 6371000 + 0.003;
  const p = project(lng, lat, a);
  if (!p || p[0] < -14 || p[0] > width + 14 || p[1] < -14 || p[1] > height + 14)
    return;
  const selected = f.id === props.selected;
  ctx.beginPath();
  let started = false;
  for (const sample of f.trail) {
    if (sample.time >= t) break;
    const q = project(...sample.coordinates, a);
    if (!q) {
      started = false;
      continue;
    }
    if (started) ctx.lineTo(...q);
    else ctx.moveTo(...q);
    started = true;
  }
  if (started) ctx.lineTo(...p);
  ctx.strokeStyle = selected ? "#fff0ac" : "rgba(112,240,220,.77)";
  ctx.lineWidth = selected ? 2.3 : 1.25;
  ctx.stroke();
  const bearing = f.heading_deg * rad;
  const ahead = project(
    lng + (0.12 * Math.sin(bearing)) / Math.max(0.05, Math.cos(lat * rad)),
    lat + 0.12 * Math.cos(bearing),
    a,
  );
  const turn = ahead ? Math.atan2(ahead[0] - p[0], p[1] - ahead[1]) : bearing;
  ctx.save();
  ctx.translate(...p);
  ctx.rotate(turn);
  const scale = selected ? 1.08 : width < 550 ? 0.64 : 0.83;
  ctx.scale(scale, scale);
  ctx.strokeStyle = "#092c32";
  ctx.lineWidth = 1.65;
  ctx.lineJoin = "round";
  ctx.stroke(silhouette);
  ctx.fillStyle = selected ? "#ffe89f" : "#a6fff0";
  ctx.fill(silhouette);
  ctx.restore();
  targets.push({ id: f.id, x: p[0], y: p[1] });
  if (selected) {
    ctx.font = "600 12px Barlow, sans-serif";
    ctx.fillStyle = "#10101de8";
    ctx.fillRect(p[0] + 10, p[1] - 17, 58, 17);
    ctx.fillStyle = "#ffe9ae";
    ctx.fillText(f.id, p[0] + 14, p[1] - 5);
  }
}
function frame(stamp) {
  raf = requestAnimationFrame(frame);
  if (stamp - lastFrame < 32 || !width || document.hidden) return;
  lastFrame = stamp;
  ctx.clearRect(0, 0, width, height);
  targets = [];
  for (const f of props.flights) {
    if (f.id !== props.selected) drawFlight(f, stamp);
  }
  const selected = props.flights.find((f) => f.id === props.selected);
  if (selected) drawFlight(selected, stamp);
}
function pointerDown(e) {
  down = [e.clientX, e.clientY];
}
function pick(e) {
  if (
    e.button !== 0 ||
    !down ||
    Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5
  )
    return;
  const box = canvas.value.getBoundingClientRect();
  let nearest,
    distance = e.pointerType === "touch" ? 15 : 11;
  for (const target of targets) {
    const d = Math.hypot(
      e.clientX - box.left - target.x,
      e.clientY - box.top - target.y,
    );
    if (d < distance) {
      nearest = target;
      distance = d;
    }
  }
  if (nearest) {
    e.auraMarker = true;
    emit("select", nearest.id);
  }
}
onMounted(() => {
  const node = canvas.value;
  ctx = node.getContext("2d");
  parent = node.parentElement;
  observer = new ResizeObserver(() => {
    width = node.clientWidth;
    height = node.clientHeight;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    node.width = Math.round(width * dpr);
    node.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  });
  observer.observe(node);
  parent.addEventListener("pointerdown", pointerDown, true);
  parent.addEventListener("pointerup", pick, true);
  raf = requestAnimationFrame(frame);
});
onBeforeUnmount(() => {
  observer?.disconnect();
  cancelAnimationFrame(raf);
  parent?.removeEventListener("pointerdown", pointerDown, true);
  parent?.removeEventListener("pointerup", pick, true);
});
</script>
<template>
  <canvas
    ref="canvas"
    class="aircraft-overlay"
    aria-label="Aviones simulados con rumbo y recorrido"
  ></canvas>
</template>
<style scoped>
.aircraft-overlay {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
</style>
