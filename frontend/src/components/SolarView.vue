<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from "vue";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { addCelestialSky } from "../services/celestialSky.js";
import { bleedCanvas, centerOnStage } from "../services/bleed.js";
import { createCometTail } from "../services/cometTail.js";
import { smallBodyGeometry } from "../services/smallBodyShape.js";
import { createBeacons } from "../services/bodyBeacons.js";
import {
  bodies,
  bodyRadius,
  equatorialToRender,
  focusTrail,
  minorBodies,
  modeledPerihelion,
  physical,
  place,
  scales,
  trajectory,
} from "../services/solar.js";
const props = defineProps({ body: String, date: String, scale: String }),
  emit = defineEmits(["body", "date", "scale"]);
const selected = ref(Object.hasOwn(bodies, props.body) ? props.body : "Earth");
// Escala real (tamaños y distancias físicas, en UA) o didáctica (aumentada y comprimida).
const mode = ref(scales.includes(props.scale) ? props.scale : "real");
// Unidad de la cola de cometa por escala: en la real, el filamento de iones mide ~0,37 UA.
const tailUnit = { real: 0.06, didactic: 1 };
// Con la cola activa, el encuadre inicial de un cometa a escala real muestra la cola entera;
// el acercamiento al núcleo (de pocos km) la oculta porque la cámara queda dentro de ella.
const closeUp = ref(false);
const epoch = ref(new Date(props.date)),
  running = ref(false),
  speed = ref(1),
  stage = ref(),
  problem = ref("");
const distance = computed(() => physical(selected.value, epoch.value).Length());
const minor = computed(() => minorBodies[selected.value]);
const physicalSource = computed(() =>
  minor.value
    ? "https://ssd.jpl.nasa.gov/tools/sbdb_lookup.html#/?sstr=" +
      minor.value.spk
    : selected.value === "Sun"
      ? "https://www.iau.org/static/resolutions/IAU2015_English.pdf"
      : selected.value === "Moon"
        ? "https://ssd.jpl.nasa.gov/sats/phys_par/"
        : "https://ssd.jpl.nasa.gov/planets/phys_par.html",
);
const names = Object.keys(bodies),
  meshes = new Map(),
  paths = new Map(),
  labels = new Map();
let scene,
  camera,
  renderer,
  controls,
  resize,
  raf,
  focused = false,
  last = 0,
  accrued = 0,
  viewHeight = 1,
  beacons,
  bodyState,
  trailLine,
  sky;
// Tramo denso de la órbita del cuerpo enfocado (ver focusTrail en solar.js).
const trail = { id: "", mode: "", centerMs: 0, halfSpanMs: 0, relative: false };
const textures = [];
function loadMap(url) {
  const texture = new THREE.TextureLoader().load(url);
  texture.colorSpace = THREE.SRGBColorSpace;
  textures.push(texture);
  return texture;
}
// Anillos en radios de Saturno (del borde interior del anillo C al exterior del A); el
// planeta es una esfera unitaria escalada, así que los anillos escalan con él.
function saturnRings() {
  const inner = 1.24,
    outer = 2.27,
    geometry = new THREE.RingGeometry(inner, outer, 160, 8);
  const pos = geometry.attributes.position,
    uv = geometry.attributes.uv;
  for (let i = 0; i < pos.count; i++)
    uv.setXY(
      i,
      (Math.hypot(pos.getX(i), pos.getY(i)) - inner) / (outer - inner),
      0.5,
    );
  const ring = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({
      map: loadMap("/maps/solar/saturn-ring.png"),
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
    }),
  );
  ring.rotation.x = -Math.PI / 2;
  return ring;
}
const tails = new Map();
const before = new THREE.Vector3(),
  after = new THREE.Vector3();
// Dirección del movimiento orbital en el espacio del render, por diferencia de ±1 día.
function velocity(id, date) {
  before.fromArray(place(id, new Date(+date - 86400000), mode.value));
  after.fromArray(place(id, new Date(+date + 86400000), mode.value));
  return after.sub(before);
}
// Rotación propia de los cuerpos menores (horas), para que el relieve se mueva con el reloj.
const spin = { Vesta: 5.342, Eros: 5.27, Halley: 52.8, Churyumov: 12.4 };
const reducedMotion = () =>
  matchMedia("(prefers-reduced-motion: reduce)").matches;
// Actividad de la cola entre 0 y 1: crece al acercarse al Sol y se apaga a ~3 UA.
const tailStrength = (id) =>
  Math.max(0, 1 - physical(id, epoch.value).Length() / 3);
function framingDistance(id) {
  const r = bodyRadius(id, mode.value),
    span = r * (id === "Saturn" ? 7.4 : 4.9);
  if (
    mode.value === "real" &&
    tails.has(id) &&
    !closeUp.value &&
    tailStrength(id) > 0
  )
    return tailUnit.real * 7;
  // En la escala didáctica se conserva una distancia mínima para ver el entorno.
  return mode.value === "real" ? span : Math.max(2.2, span);
}
function toggleCloseUp() {
  closeUp.value = !closeUp.value;
  focus(true);
}
// Mantiene sobre el cuerpo enfocado una línea de órbita lo bastante densa para su tamaño real.
function refreshTrail() {
  if (!trailLine) return;
  const id = selected.value;
  if (!focused || id === "Sun") {
    trailLine.visible = false;
    return;
  }
  const stale =
    trail.id !== id ||
    trail.mode !== mode.value ||
    Math.abs(+epoch.value - trail.centerMs) > trail.halfSpanMs * 0.35;
  if (stale) {
    const data = focusTrail(id, epoch.value, mode.value);
    if (!data) {
      trailLine.visible = false;
      return;
    }
    trailLine.geometry.dispose();
    trailLine.geometry = new THREE.BufferGeometry().setFromPoints(
      data.points.map((v) => new THREE.Vector3(...v)),
    );
    Object.assign(trail, {
      id,
      mode: mode.value,
      centerMs: data.centerMs,
      halfSpanMs: data.halfSpanMs,
      relative: !data.anchor,
    });
    if (data.anchor) trailLine.position.fromArray(data.anchor);
  }
  if (trail.relative) trailLine.position.copy(meshes.get("Earth").position);
  trailLine.visible = true;
}
function visitPerihelion() {
  running.value = false;
  changeDate(
    modeledPerihelion(selected.value, epoch.value).toISOString().slice(0, 19),
  );
  choose(selected.value);
}
function sunHalo() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d"),
    gradient = g.createRadialGradient(64, 64, 8, 64, 64, 64);
  gradient.addColorStop(0, "#fff6be");
  gradient.addColorStop(0.38, "#ffad494f");
  gradient.addColorStop(1, "#ff5f1700");
  g.fillStyle = gradient;
  g.fillRect(0, 0, 128, 128);
  const texture = new THREE.CanvasTexture(c);
  textures.push(texture);
  const s = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  // El Sol es una esfera unitaria escalada: el halo mide 5,7 radios solares de ancho.
  s.scale.set(5.7, 5.7, 1);
  return s;
}
const target = new THREE.Vector3(),
  delta = new THREE.Vector3();
function reset() {
  focused = false;
  controls?.target.set(0, 0, 0);
  // En la escala real, a ~72 UA se ve hasta la órbita de Neptuno.
  if (mode.value === "real") camera?.position.set(0, 45, 56);
  else camera?.position.set(0, 54, 67);
  limits();
  controls?.update();
}
// Distancias de zoom según la escala y el cuerpo enfocado. El zoom es multiplicativo, así
// que recorre de un núcleo de cometa de pocos km al sistema completo.
function limits() {
  if (!controls) return;
  const r = bodyRadius(focused ? selected.value : "Sun", mode.value);
  controls.minDistance = r * 1.3;
  controls.maxDistance = mode.value === "real" ? 400 : 180;
  controls.zoomSpeed = mode.value === "real" ? 2.2 : 1;
}
function setScale(next) {
  if (next === mode.value || !scales.includes(next)) return;
  mode.value = next;
  emit("scale", next);
  rescale();
  positions();
  redrawPaths();
  if (focused) focus(true);
  else reset();
}
function rescale() {
  for (const [id, mesh] of meshes)
    mesh.scale.setScalar(bodyRadius(id, mode.value));
}
function choose(id) {
  if (!bodies[id]) return;
  if (id !== selected.value) closeUp.value = false;
  selected.value = id;
  emit("body", id);
  focused = true;
  focus(true);
  refreshTrail();
}
function focus(jump = false) {
  if (!focused || !controls) return;
  target.copy(meshes.get(selected.value).position);
  if (jump) {
    const distance = framingDistance(selected.value);
    camera.position
      .copy(target)
      .add(
        new THREE.Vector3(2.8, 3.6, 6.4)
          .normalize()
          .multiplyScalar(distance / Math.min(1, camera.aspect)),
      );
    limits();
  } else {
    delta.subVectors(target, controls.target);
    camera.position.add(delta);
  }
  controls.target.copy(target);
}
function positions() {
  for (const [id, m] of meshes)
    m.position.fromArray(place(id, epoch.value, mode.value));
  for (const [id, hours] of Object.entries(spin))
    meshes.get(id).rotation.y =
      ((+epoch.value / 3600000 / hours) % 1) * 2 * Math.PI;
  for (const [id, tail] of tails)
    tail.update({
      nucleus: meshes.get(id).position,
      velocity: velocity(id, epoch.value),
      strength: tailStrength(id),
      unit: tailUnit[mode.value],
    });
  if (paths.has("Moon"))
    paths.get("Moon").position.copy(meshes.get("Earth").position);
  refreshTrail();
  focus();
}
function redrawPaths() {
  for (const [id, path] of paths) {
    path.geometry.dispose();
    path.geometry = new THREE.BufferGeometry().setFromPoints(
      trajectory(id, epoch.value, mode.value).map(
        (v) => new THREE.Vector3(...v),
      ),
    );
  }
}
function changeDate(raw) {
  const d = new Date(raw + "Z");
  if (
    !Number.isFinite(+d) ||
    d.getUTCFullYear() < 1700 ||
    d.getUTCFullYear() > 2200
  )
    return;
  epoch.value = d;
  emit("date", d.toISOString());
  positions();
  redrawPaths();
}
function point(event) {
  const bounds = renderer.domElement.getBoundingClientRect();
  const ray = new THREE.Raycaster();
  ray.setFromCamera(
    {
      x: ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
      y: 1 - ((event.clientY - bounds.top) / bounds.height) * 2,
    },
    camera,
  );
  const hit = ray.intersectObjects([...meshes.values()], false)[0];
  if (hit) return choose(hit.object.name);
  // A escala real casi todo mide menos de un píxel: se elige la baliza más cercana.
  let best = null,
    bestDistance = 12;
  for (const [id, mesh] of meshes) {
    const p = target.copy(mesh.position).project(camera);
    if (p.z > 1) continue;
    const x = ((p.x + 1) / 2) * bounds.width + bounds.left,
      y = ((1 - p.y) / 2) * bounds.height + bounds.top,
      d = Math.hypot(x - event.clientX, y - event.clientY);
    if (d < bestDistance) [best, bestDistance] = [id, d];
  }
  if (best) choose(best);
}
function frame(time) {
  raf = requestAnimationFrame(frame);
  if (running.value && last) {
    accrued += Math.min(250, time - last);
    if (accrued >= 100) {
      epoch.value = new Date(+epoch.value + accrued * speed.value * 86400);
      accrued = 0;
      positions();
      if (epoch.value.getUTCFullYear() >= 2200) running.value = false;
    }
  }
  last = time;
  if (!reducedMotion())
    for (const tail of tails.values()) tail.setTime(time / 1000);
  controls.update();
  beacons.update(bodyState, camera, viewHeight);
  renderer.render(scene, camera);
  const w = stage.value.clientWidth,
    h = stage.value.clientHeight;
  const reserved = [];
  // Reserve label space for the selected body first when nearby orbits overlap on screen.
  for (const id of [
    selected.value,
    ...names.filter((n) => n !== selected.value),
  ]) {
    const label = labels.get(id);
    if (!label) continue;
    const p = target.copy(meshes.get(id).position).project(camera);
    label.hidden =
      p.z > 1 ||
      p.z < -1 ||
      Math.abs(p.x) > 1 ||
      Math.abs(p.y) > 1 ||
      (focused && id !== selected.value);
    if (focused && id === selected.value) label.hidden = true;
    if (label.hidden) continue;
    const x = ((1 + p.x) * w) / 2 + 7,
      y = ((1 - p.y) * h) / 2 + 6,
      lw = bodies[id][0].length * 6.1 + 5;
    if (
      reserved.some(
        (r) => x < r.x + r.w && x + lw > r.x && Math.abs(y - r.y) < 14,
      )
    ) {
      label.hidden = true;
      continue;
    }
    reserved.push({ x, y, w: lw });
    label.style.transform =
      "translate(" +
      (((1 + p.x) * w) / 2 + 7) +
      "px," +
      (((1 - p.y) * h) / 2 + 6) +
      "px)";
  }
}
onMounted(() => {
  try {
    scene = new THREE.Scene();
    sky = addCelestialSky(scene, {
      pixelRatio: Math.min(devicePixelRatio, 1.75),
    });
    sky.setFrame(equatorialToRender);
    // Búfer de profundidad logarítmico: la escala real va de núcleos de pocos km a 400 UA.
    camera = new THREE.PerspectiveCamera(52, 1, 1e-9, 2e4);
    renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: true,
      logarithmicDepthBuffer: true,
    });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
    stage.value.prepend(renderer.domElement);
    controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.minDistance = 1;
    controls.maxDistance = 180;
    scene.add(new THREE.AmbientLight(0xffffff, 0.75));
    const sunLight = new THREE.PointLight(0xffefdb, 3.1, 0, 0);
    scene.add(sunLight);
    for (const id of names) {
      const color = bodies[id][3];
      const isMinor = Boolean(minorBodies[id]);
      const map = isMinor
        ? null
        : loadMap("/maps/solar/" + id.toLowerCase() + ".jpg");
      const material =
        id === "Sun"
          ? new THREE.MeshBasicMaterial({ color: 0xffffff, map })
          : isMinor
            ? new THREE.MeshStandardMaterial({
                vertexColors: true,
                roughness: 0.96,
              })
            : new THREE.MeshStandardMaterial({
                color: map ? "white" : color,
                map,
                roughness: 1,
              });
      const mesh = new THREE.Mesh(
        isMinor ? smallBodyGeometry(id) : new THREE.SphereGeometry(1, 96, 64),
        material,
      );
      mesh.name = id;
      meshes.set(id, mesh);
      scene.add(mesh);
      if (id === "Saturn") {
        mesh.rotation.z = 0.467;
        mesh.add(saturnRings());
      }
      if (id === "Sun") mesh.add(sunHalo());
      if (minorBodies[id]?.kind === "Cometa") {
        const tail = createCometTail(renderer.getPixelRatio());
        scene.add(tail.object);
        tails.set(id, tail);
      }
      // Todas las geometrías tienen radio (medio) 1: la escala es el radio según el modo.
      mesh.scale.setScalar(bodyRadius(id, mode.value));
      if (id !== "Sun") {
        const path = new THREE.Line(
          new THREE.BufferGeometry(),
          new THREE.LineBasicMaterial({
            color: isMinor ? "#4b7182" : "#71677b",
            transparent: true,
            opacity: isMinor ? 0.48 : 0.74,
          }),
        );
        paths.set(id, path);
        scene.add(path);
      }
    }
    trailLine = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({
        color: "#d9c4f0",
        transparent: true,
        opacity: 0.85,
      }),
    );
    trailLine.frustumCulled = false;
    trailLine.visible = false;
    scene.add(trailLine);
    beacons = createBeacons(
      names.map((id) => ({
        id,
        color: bodies[id][3],
        size: id === "Sun" ? 10 : 5,
      })),
      renderer.getPixelRatio(),
    );
    scene.add(beacons.object);
    bodyState = new Map(
      names.map((id) => [
        id,
        {
          position: meshes.get(id).position,
          get radius() {
            return bodyRadius(id, mode.value);
          },
        },
      ]),
    );
    resize = bleedCanvas(stage.value, (view) => {
      viewHeight = view.height;
      renderer.setSize(view.width, view.height);
      camera.aspect = view.width / Math.max(view.height, 1);
      centerOnStage(camera, 52, view);
      for (const tail of tails.values()) tail.resize(view.height);
    });
    positions();
    redrawPaths();
    reset();
    if (selected.value !== "Earth") choose(selected.value);
    renderer.domElement.addEventListener("click", point);
    raf = requestAnimationFrame(frame);
  } catch (e) {
    console.error(e);
    problem.value =
      "WebGL indisponible. Las fichas astronómicas siguen accesibles.";
  }
});
onBeforeUnmount(() => {
  emit("date", epoch.value.toISOString());
  cancelAnimationFrame(raf);
  resize?.();
  controls?.dispose();
  renderer?.domElement.removeEventListener("click", point);
  sky?.dispose();
  scene?.traverse((o) => {
    o.geometry?.dispose();
    o.material?.dispose();
  });
  textures.forEach((t) => t.dispose());
  renderer?.dispose();
  renderer?.forceContextLoss();
});
</script>
<template>
  <div class="solar-layout">
    <aside>
      <h1>Sistema Solar</h1>
      <label
        >Cuerpo celeste<select
          :value="selected"
          @change="choose($event.target.value)"
        >
          <optgroup
            v-for="group in ['Sol, planetas y Luna', 'Asteroide', 'Cometa']"
            :key="group"
            :label="
              group === 'Cometa'
                ? 'Cometas'
                : group === 'Asteroide'
                  ? 'Asteroides'
                  : group
            "
          >
            <option
              v-for="id in names.filter(
                (id) =>
                  (minorBodies[id]?.kind || 'Sol, planetas y Luna') === group,
              )"
              :value="id"
              :key="id"
            >
              {{ bodies[id][0] }}
            </option>
          </optgroup>
        </select></label
      >
      <div class="scale-toggle" role="group" aria-label="Escala">
        <button :aria-pressed="mode === 'real'" @click="setScale('real')">
          Escala real
        </button>
        <button
          :aria-pressed="mode === 'didactic'"
          @click="setScale('didactic')"
        >
          Escala didáctica
        </button>
      </div>
      <section>
        <h2>{{ bodies[selected][0] }}</h2>
        <p>
          {{
            minor
              ? "Diámetro publicado"
              : selected === "Sun"
                ? "Radio nominal"
                : "Radio medio"
          }}
          ·
          {{
            (minor?.diameterKm ?? bodies[selected][1]).toLocaleString("es-CL")
          }}
          km
        </p>
        <p>Distancia estimada al Sol · {{ distance.toFixed(5) }} UA</p>
        <p v-if="selected === 'Saturn'">
          Los anillos contienen partículas de hielo, roca y polvo.
          <a
            href="https://science.nasa.gov/saturn/facts/"
            target="_blank"
            rel="noopener"
            >NASA ↗</a
          >
        </p>
        <p v-if="minor" class="source-note">
          {{ minor.kind }} · Forma ilustrativa. Órbita kepleriana aproximada con
          elementos de JPL del 7 dic 2026.
        </p>
        <a
          class="source-link"
          :href="physicalSource"
          target="_blank"
          rel="noopener"
          >Ficha física · {{ selected === "Sun" ? "UAI" : "NASA/JPL" }} ↗</a
        >
        <template v-if="minor?.kind === 'Cometa'"
          ><button @click="visitPerihelion">Ver perihelio del modelo</button
          ><button
            v-if="mode === 'real' && distance < 3"
            @click="toggleCloseUp"
          >
            {{ closeUp ? "Ver la cola completa" : "Acercar al núcleo" }}</button
          ><small v-if="distance < 3"
            >Cola ilustrativa orientada en sentido opuesto al Sol.</small
          ><small v-else class="comet-note"
            >Sin cola visible: a {{ distance.toFixed(2) }} UA el hielo casi no
            se sublima. La cola aparece a menos de 3 UA del Sol; usa «Ver
            perihelio del modelo».</small
          ></template
        >
        <button @click="choose(selected)">Enfocar cuerpo</button>
      </section>
      <section>
        <h2>Reloj orbital</h2>
        <label
          >Fecha UTC<input
            type="datetime-local"
            min="1700-01-01T00:00"
            max="2200-01-01T00:00"
            :value="epoch.toISOString().slice(0, 16)"
            @change="changeDate($event.target.value)" /></label
        ><label
          >Velocidad<select v-model.number="speed">
            <option v-for="d in [0.1, 1, 7, 30]" :key="d" :value="d">
              {{ d }} días por segundo
            </option>
          </select></label
        ><button
          @click="
            running = !running;
            emit('date', epoch.toISOString());
          "
        >
          {{ running ? "Pausar reloj" : "Avanzar reloj" }}
        </button>
      </section>
      <small
        >Posiciones de planetas y Luna calculadas con Astronomy Engine.
        Distancias en unidades astronómicas.
        {{
          mode === "real"
            ? "Tamaños y distancias a escala real: acércate para ver cada cuerpo."
            : "Radios y separación orbital a escala didáctica."
        }}
        <a
          href="https://ssd.jpl.nasa.gov/horizons/"
          target="_blank"
          rel="noopener"
          >Horizons</a
        >
        ·
        <a
          href="https://www.solarsystemscope.com/textures/"
          target="_blank"
          rel="noopener"
          >Texturas de Solar System Scope</a
        >
        (<a
          href="https://creativecommons.org/licenses/by/4.0/"
          target="_blank"
          rel="noopener"
          >CC BY 4.0</a
        >).</small
      >
    </aside>
    <div class="stage">
      <div ref="stage" class="solar-canvas">
        <span
          class="body-label"
          v-for="id in names"
          :key="id"
          :ref="
            (el) => {
              if (el) labels.set(id, el);
            }
          "
          >{{ bodies[id][0] }}</span
        >
      </div>
      <p class="notice" v-if="problem">{{ problem }}</p>
      <div class="camera"><button @click="reset">Vista orbital</button></div>
    </div>
  </div>
</template>
<style scoped>
.scale-toggle {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 3px;
  margin: 12px 0 4px;
  padding: 3px;
  border: 1px solid #533856;
  border-radius: 12px;
  background: #140e1ecf;
}
.scale-toggle button {
  border-color: transparent;
  background: transparent;
  border-radius: 9px;
  padding: 0.42rem 0.5rem;
  font-size: 0.86rem;
  color: #d8c6dd;
}
.scale-toggle button[aria-pressed="true"] {
  background: #392035;
  border-color: #825573;
  color: #ffe0f0;
}
.comet-note,
section > small {
  display: block;
  margin: 0.4rem 0;
}
.body-label {
  position: absolute;
  left: 0;
  top: 0;
  pointer-events: none;
  color: #d8d7e7;
  font-size: 11px;
  text-shadow: 0 1px 3px #000;
}
</style>
