import minor from "./smallBodies.json" with { type: "json" };
import { AstroTime, HelioVector, MakeTime, Vector } from "astronomy-engine";
// Radios medios en kilómetros, período sideral en días, color y radio de dibujo.
export const bodies = {
  Sun: ["Sol", 695700, 0, "#ffca6d", 2.1],
  Mercury: ["Mercurio", 2439.4, 87.969, "#b6a599", 0.4],
  Venus: ["Venus", 6051.8, 224.701, "#e4b77e", 0.62],
  Earth: ["Tierra", 6371, 365.256, "#83b9e7", 0.66],
  Moon: ["Luna", 1737.4, 27.322, "#c7c9d5", 0.25],
  Mars: ["Marte", 3389.5, 686.98, "#e38d69", 0.53],
  Jupiter: ["Júpiter", 69911, 4332.59, "#dfbfa6", 1.35],
  Saturn: ["Saturno", 58232, 10759.2, "#d7c596", 1.12],
  Uranus: ["Urano", 25362, 30688.5, "#9fdee3", 0.88],
  Neptune: ["Neptuno", 24622, 60182, "#739ae2", 0.86],
};
export const minorBodies = minor;
for (const [id, b] of Object.entries(minor)) {
  bodies[id] = [
    b.name,
    b.diameterKm / 2,
    b.period,
    b.kind === "Cometa" ? "#8acecc" : "#af9e91",
    b.kind === "Cometa" ? 0.32 : 0.4,
  ];
}
const rad = Math.PI / 180;
export function modeledPerihelion(id, date) {
  const b = minor[id],
    jd = 2451545 + MakeTime(date).tt;
  const reference = b.epochJD - b.mean / b.motion;
  const closest =
    reference + Math.round((jd - reference) / b.period) * b.period;
  return AstroTime.FromTerrestrialTime(closest - 2451545).date;
}
export function smallEcliptic(id, date) {
  const b = minor[id],
    elapsed = 2451545 + MakeTime(date).tt - b.epochJD;
  const M = ((b.mean + b.motion * elapsed) % 360) * rad;
  let E = b.e > 0.8 ? (M < 0 ? -Math.PI : Math.PI) : M;
  for (let i = 0; i < 30; i++) {
    const delta = (E - b.e * Math.sin(E) - M) / (1 - b.e * Math.cos(E));
    E -= delta;
    if (Math.abs(delta) < 1e-13) break;
  }
  const x = b.a * (Math.cos(E) - b.e),
    y = b.a * Math.sqrt(1 - b.e * b.e) * Math.sin(E);
  const w = b.peri * rad,
    o = b.node * rad,
    inc = b.i * rad;
  const u = x * Math.cos(w) - y * Math.sin(w),
    v = x * Math.sin(w) + y * Math.cos(w);
  return [
    Math.cos(o) * u - Math.sin(o) * Math.cos(inc) * v,
    Math.sin(o) * u + Math.cos(o) * Math.cos(inc) * v,
    Math.sin(inc) * v,
  ];
}
export function physical(body, date) {
  if (minor[body]) {
    const [x, y, z] = smallEcliptic(body, date),
      tilt = 23.4392911 * rad;
    return new Vector(
      x,
      y * Math.cos(tilt) - z * Math.sin(tilt),
      y * Math.sin(tilt) + z * Math.cos(tilt),
      MakeTime(date),
    );
  }
  return HelioVector(body, date);
}
const obliquity = (23.4392911 * Math.PI) / 180;
// Ecuatorial J2000 → espacio del render (eclíptica en el plano xz). Matriz por filas.
export const equatorialToRender = [
  1,
  0,
  0,
  0,
  -Math.sin(obliquity),
  Math.cos(obliquity),
  0,
  -Math.cos(obliquity),
  -Math.sin(obliquity),
];
function plane({ x, y, z }) {
  const m = equatorialToRender;
  return [0, 3, 6].map((r) => m[r] * x + m[r + 1] * y + m[r + 2] * z);
}
export function visual(body, date) {
  if (body === "Sun") return [0, 0, 0];
  const v = physical(body, date);
  if (body === "Moon") {
    const earth = physical("Earth", date);
    const delta = plane({
      x: v.x - earth.x,
      y: v.y - earth.y,
      z: v.z - earth.z,
    });
    return visual("Earth", date).map((x, i) => x + delta[i] * 750);
  }
  const distance = Math.hypot(v.x, v.y, v.z);
  return plane(v).map((x) => (x / distance) * (3 + 11 * Math.log1p(distance)));
}
// Unidad astronómica en kilómetros (IAU 2012).
export const AU_KM = 149597870.7;
// Escalas del Sistema Solar:
// - real: posiciones y radios físicos en UA, en el marco del render;
// - didactic: distancias comprimidas en escala logarítmica y radios aumentados.
export const scales = ["real", "didactic"];
export function realPosition(body, date) {
  if (body === "Sun") return [0, 0, 0];
  return plane(physical(body, date));
}
export function place(body, date, scale = "didactic") {
  return scale === "real" ? realPosition(body, date) : visual(body, date);
}
export function bodyRadius(body, scale = "didactic") {
  return scale === "real" ? bodies[body][1] / AU_KM : bodies[body][4];
}
export function trajectory(body, date, scale = "didactic") {
  const days = bodies[body][2];
  return Array.from({ length: 97 }, (_, i) => {
    const t = new Date(+date + (days * 86400000 * i) / 96);
    const point = place(body, t, scale);
    if (body !== "Moon") return point;
    const origin = place("Earth", t, scale);
    return point.map((n, j) => n - origin[j]);
  });
}
