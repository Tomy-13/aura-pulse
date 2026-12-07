<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from "vue";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { addCelestialSky } from "../services/celestialSky.js";
import {
  bodies,
  minorBodies,
  modeledPerihelion,
  physical,
  trajectory,
  visual,
} from "../services/solar.js";
const props = defineProps({ body: String, date: String }),
  emit = defineEmits(["body", "date"]);
const selected = ref(Object.hasOwn(bodies, props.body) ? props.body : "Earth");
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
  disposeSky;
const textures = [];
function loadMap(url) {
  const texture = new THREE.TextureLoader().load(url);
  texture.colorSpace = THREE.SRGBColorSpace;
  textures.push(texture);
  return texture;
}
function saturnRings() {
  const inner = 1.32,
    outer = 2.57,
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
const tailAxis = new THREE.Vector3(1, 0, 0),
  radial = new THREE.Vector3();
function makeCometTail() {
  const coords = [],
    colors = [];
  for (let i = 0; i < 500; i++) {
    const t = (i + 0.5) / 500,
      angle = i * 2.39996,
      spread = Math.sqrt(t) * (0.22 + 0.18 * Math.sin(i * 7.15));
    coords.push(4.8 * t, Math.cos(angle) * spread, Math.sin(angle) * spread);
    colors.push(0.4 * (1 - t), 0.85 * (1 - t), 1 - t);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(coords, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  return new THREE.Points(
    geo,
    new THREE.PointsMaterial({
      size: 0.075,
      vertexColors: true,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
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
  s.scale.set(12, 12, 1);
  return s;
}
const target = new THREE.Vector3(),
  delta = new THREE.Vector3();
function reset() {
  focused = false;
  controls?.target.set(0, 0, 0);
  camera?.position.set(0, 54, 67);
  controls?.update();
}
function choose(id) {
  if (!bodies[id]) return;
  selected.value = id;
  emit("body", id);
  focused = true;
  focus(true);
}
function focus(jump = false) {
  if (!focused || !controls) return;
  target.copy(meshes.get(selected.value).position);
  if (jump) {
    camera.position
      .copy(target)
      .add(
        new THREE.Vector3(2.8, 3.6, 6.4)
          .normalize()
          .multiplyScalar(
            Math.max(
              2.2,
              bodies[selected.value][4] *
                (selected.value === "Saturn" ? 7.4 : 4.9),
            ) / Math.min(1, camera.aspect),
          ),
      );
  } else {
    delta.subVectors(target, controls.target);
    camera.position.add(delta);
  }
  controls.target.copy(target);
}
function positions() {
  for (const [id, m] of meshes) m.position.fromArray(visual(id, epoch.value));
  for (const [id, tail] of tails) {
    const strength = Math.max(0, 1 - physical(id, epoch.value).Length() / 3);
    tail.visible = strength > 0;
    if (tail.visible) {
      tail.position.copy(meshes.get(id).position);
      tail.quaternion.setFromUnitVectors(
        tailAxis,
        radial.copy(tail.position).normalize(),
      );
      tail.scale.setScalar(strength * 1.6);
    }
  }
  if (paths.has("Moon"))
    paths.get("Moon").position.copy(meshes.get("Earth").position);
  focus();
}
function redrawPaths() {
  for (const [id, path] of paths) {
    path.geometry.dispose();
    path.geometry = new THREE.BufferGeometry().setFromPoints(
      trajectory(id, epoch.value).map((v) => new THREE.Vector3(...v)),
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
  if (hit) choose(hit.object.name);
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
  controls.update();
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
    disposeSky = addCelestialSky(scene);
    camera = new THREE.PerspectiveCamera(52, 1, 0.05, 500);
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
    stage.value.prepend(renderer.domElement);
    controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.minDistance = 1;
    controls.maxDistance = 180;
    scene.add(new THREE.AmbientLight(0xffffff, 1.45));
    const sunLight = new THREE.PointLight(0xffefdb, 2.25, 0, 0);
    scene.add(sunLight);
    for (const id of names) {
      const [, , , color, radius] = bodies[id];
      const isMinor = Boolean(minorBodies[id]);
      const map = isMinor
        ? null
        : loadMap("/maps/solar/" + id.toLowerCase() + ".jpg");
      const material =
        id === "Sun"
          ? new THREE.MeshBasicMaterial({ color: 0xffffff, map })
          : new THREE.MeshStandardMaterial({
              color: map ? "white" : color,
              map,
              roughness: 1,
            });
      const mesh = new THREE.Mesh(
        isMinor
          ? new THREE.IcosahedronGeometry(radius, 1)
          : new THREE.SphereGeometry(radius, 96, 64),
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
        const tail = makeCometTail();
        scene.add(tail);
        tails.set(id, tail);
      }
      if (isMinor) mesh.scale.set(1.27, 0.82, 0.91);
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
    resize = new ResizeObserver(() => {
      const w = stage.value.clientWidth,
        h = stage.value.clientHeight;
      renderer.setSize(w, h);
      camera.aspect = w / Math.max(h, 1);
      camera.updateProjectionMatrix();
    });
    resize.observe(stage.value);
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
  resize?.disconnect();
  controls?.dispose();
  renderer?.domElement.removeEventListener("click", point);
  disposeSky?.();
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
          ><small v-if="distance < 3"
            >Cola ilustrativa orientada en sentido opuesto al Sol.</small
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
        Distancias en unidades astronómicas. Radios y separación orbital a
        escala visual.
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
