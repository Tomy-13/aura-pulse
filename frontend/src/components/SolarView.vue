<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from "vue";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { bodies, physical, trajectory, visual } from "../services/solar.js";
const props = defineProps({ body: String, date: String }),
  emit = defineEmits(["body", "date"]);
const selected = ref(Object.hasOwn(bodies, props.body) ? props.body : "Earth");
const epoch = ref(new Date(props.date)),
  running = ref(false),
  speed = ref(1),
  stage = ref(),
  problem = ref("");
const distance = computed(() => physical(selected.value, epoch.value).Length());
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
  earthTexture;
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
        new THREE.Vector3(2.8, 3.6, 6.4).multiplyScalar(
          bodies[selected.value][4] + 0.8,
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
  for (const [id, label] of labels) {
    const p = target.copy(meshes.get(id).position).project(camera);
    label.hidden =
      p.z > 1 ||
      p.z < -1 ||
      Math.abs(p.x) > 1 ||
      Math.abs(p.y) > 1 ||
      (focused && id !== selected.value);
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
    camera = new THREE.PerspectiveCamera(52, 1, 0.05, 500);
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
    stage.value.prepend(renderer.domElement);
    controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.minDistance = 1;
    controls.maxDistance = 180;
    scene.add(new THREE.AmbientLight(0xffffff, 1.45));
    const sunLight = new THREE.PointLight(0xffe4bc, 250, 0, 0.7);
    scene.add(sunLight);
    earthTexture = new THREE.TextureLoader().load("/maps/earth.jpg");
    earthTexture.colorSpace = THREE.SRGBColorSpace;
    for (const id of names) {
      const [, , , color, radius] = bodies[id];
      const material =
        id === "Sun"
          ? new THREE.MeshBasicMaterial({ color })
          : new THREE.MeshStandardMaterial({
              color: id === "Earth" ? "white" : color,
              map: id === "Earth" ? earthTexture : null,
              roughness: 1,
            });
      const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(radius, 40, 24),
        material,
      );
      mesh.name = id;
      meshes.set(id, mesh);
      scene.add(mesh);
      if (id === "Saturn") {
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(1.4, 2.1, 64),
          new THREE.MeshBasicMaterial({
            color: "#d5b68c",
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.75,
          }),
        );
        ring.rotation.x = 1.1;
        mesh.add(ring);
      }
      if (id !== "Sun") {
        const path = new THREE.Line(
          new THREE.BufferGeometry(),
          new THREE.LineBasicMaterial({ color: "#51566e" }),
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
  scene?.traverse((o) => {
    o.geometry?.dispose();
    o.material?.dispose();
  });
  earthTexture?.dispose();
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
          <option v-for="id in names" :value="id" :key="id">
            {{ bodies[id][0] }}
          </option>
        </select></label
      >
      <section>
        <h2>{{ bodies[selected][0] }}</h2>
        <p>
          Radio medio · {{ bodies[selected][1].toLocaleString("es-CL") }} km
        </p>
        <p>Distancia al Sol · {{ distance.toFixed(5) }} UA</p>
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
            <option v-for="d in [0.1, 1, 7, 30]" :value="d">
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
        >Astronomy Engine · distancias en unidades astronómicas. Radios y
        separación orbital a escala visual.</small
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
