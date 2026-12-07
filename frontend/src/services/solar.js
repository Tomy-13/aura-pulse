import { HelioVector } from "astronomy-engine";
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
export function physical(body, date) {
  return HelioVector(body, date);
}
function plane({ x, y, z }) {
  const obliquity = (23.4392911 * Math.PI) / 180;
  return [
    x,
    z * Math.cos(obliquity) - y * Math.sin(obliquity),
    -(y * Math.cos(obliquity) + z * Math.sin(obliquity)),
  ];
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
export function trajectory(body, date) {
  const days = bodies[body][2];
  return Array.from({ length: 97 }, (_, i) => {
    const t = new Date(+date + (days * 86400000 * i) / 96);
    const point = visual(body, t);
    if (body !== "Moon") return point;
    const origin = visual("Earth", t);
    return point.map((n, j) => n - origin[j]);
  });
}
