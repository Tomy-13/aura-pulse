import { BufferGeometry, Color, Float32BufferAttribute, Vector3 } from "three";

// Formas ilustrativas de asteroides y núcleos de cometa. Cada perfil resume la silueta
// publicada del cuerpo; el relieve (ruido y cráteres) es procedimental y determinista.
export const shapeProfiles = {
  // Esferoide achatado con la cuenca Rheasilvia en el polo sur.
  Vesta: {
    seed: 4,
    axes: [1, 0.94, 0.84],
    roughness: 0.11,
    craters: 46,
    basin: { center: [0, -1, 0.15], radius: 0.95, depth: 0.12 },
    color: "#8c857b",
  },
  // Alargado (34 × 11 × 11 km) y curvado.
  Eros: {
    seed: 433,
    axes: [1.7, 0.62, 0.58],
    bend: 0.22,
    roughness: 0.1,
    craters: 32,
    color: "#8f7a60",
  },
  // Núcleo en forma de cacahuete (15 × 8 × 8 km), muy oscuro.
  Halley: {
    seed: 1,
    axes: [1.5, 0.78, 0.74],
    waist: 0.16,
    roughness: 0.12,
    craters: 10,
    color: "#3a3632",
  },
  // Dos lóbulos unidos por un cuello (forma de «pato de goma»).
  Churyumov: {
    seed: 67,
    lobes: [
      { center: [-0.42, -0.05, 0], radius: 0.78 },
      { center: [0.62, 0.22, 0.02], radius: 0.56 },
    ],
    roughness: 0.11,
    craters: 8,
    color: "#3d3935",
  },
};

function generator(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function unit(random) {
  // Dirección uniforme sobre la esfera.
  const z = random() * 2 - 1,
    t = random() * 2 * Math.PI,
    r = Math.sqrt(1 - z * z);
  return new Vector3(r * Math.cos(t), z, r * Math.sin(t));
}

// Ruido suave sobre la esfera: suma de ondas en direcciones aleatorias, por octavas.
function fractal(random, octaves = 7) {
  const waves = [];
  for (let o = 0; o < octaves; o++)
    for (let k = 0; k < 4; k++)
      waves.push({
        dir: unit(random),
        freq: 2.1 * 2 ** o,
        phase: random() * 2 * Math.PI,
        amp: 0.62 ** o / 4,
      });
  return (n) =>
    waves.reduce(
      (sum, w) => sum + w.amp * Math.sin(w.dir.dot(n) * w.freq + w.phase),
      0,
    );
}

// Perfil de cráter: cuenca parabólica con borde elevado. `d` es el ángulo al centro.
function crater(d, radius, depth) {
  const x = d / radius;
  if (x < 1) return depth * (x * x - 1) + depth * 0.18;
  if (x < 1.45) return depth * 0.18 * (1 - (x - 1) / 0.45) ** 2;
  return 0;
}

// Distancia desde el origen hasta la superficie de un elipsoide a lo largo de `n`.
function ellipsoid(n, [a, b, c]) {
  return 1 / Math.sqrt((n.x / a) ** 2 + (n.y / b) ** 2 + (n.z / c) ** 2);
}

// Distancia hasta la unión suave de esferas (lóbulos) a lo largo de `n`.
function lobes(n, list) {
  const k = 9;
  let sum = 0;
  for (const { center, radius } of list) {
    const c = new Vector3(...center),
      along = n.dot(c),
      disc = along * along - c.lengthSq() + radius * radius;
    const hit = disc > 0 ? along + Math.sqrt(disc) : 0.05;
    sum += Math.exp(k * hit);
  }
  return Math.log(sum) / k;
}

// Radio relativo de la superficie en la dirección unitaria `n` y factor de albedo local.
export function surfaceSampler(id) {
  const p = shapeProfiles[id];
  if (!p) throw Error("Sin perfil de forma para " + id);
  const random = generator(p.seed);
  const relief = fractal(random),
    tone = fractal(random, 3);
  const craters = Array.from({ length: p.craters }, () => ({
    center: unit(random),
    radius: 0.06 + random() ** 2.4 * 0.34,
    depth: 0.03 + random() * 0.06,
  }));
  if (p.basin)
    craters.push({
      center: new Vector3(...p.basin.center).normalize(),
      radius: p.basin.radius,
      depth: p.basin.depth,
    });
  for (const c of craters)
    c.reach = Math.cos(Math.min(Math.PI, c.radius * 1.45));
  return (n) => {
    let r = p.lobes ? lobes(n, p.lobes) : ellipsoid(n, p.axes);
    if (p.waist) r *= 1 - p.waist * Math.exp(-(n.x * n.x) / 0.06);
    let bowl = 0;
    for (const c of craters) {
      const cos = c.center.dot(n);
      // Fuera del borde (1,45 radios) el cráter no aporta: se evita el arcocoseno.
      if (cos < c.reach) continue;
      bowl += crater(Math.acos(Math.min(1, cos)), c.radius, c.depth);
    }
    const height = 1 + p.roughness * relief(n) + bowl;
    return {
      radius: r * height,
      albedo: Math.min(1.25, Math.max(0.65, 0.95 + 0.6 * tone(n) + 1.4 * bowl)),
    };
  };
}

// Icoesfera indexada: 12 vértices iniciales y `level` subdivisiones con caché de puntos
// medios (nivel 5: 10 242 vértices). Indexada desde el origen, sin fusionar vértices.
export function icosphere(level) {
  const t = (1 + Math.sqrt(5)) / 2;
  const positions = [
    [-1, t, 0],
    [1, t, 0],
    [-1, -t, 0],
    [1, -t, 0],
    [0, -1, t],
    [0, 1, t],
    [0, -1, -t],
    [0, 1, -t],
    [t, 0, -1],
    [t, 0, 1],
    [-t, 0, -1],
    [-t, 0, 1],
  ].map(([x, y, z]) => {
    const l = Math.hypot(x, y, z);
    return [x / l, y / l, z / l];
  });
  let faces = [
    [0, 11, 5],
    [0, 5, 1],
    [0, 1, 7],
    [0, 7, 10],
    [0, 10, 11],
    [1, 5, 9],
    [5, 11, 4],
    [11, 10, 2],
    [10, 7, 6],
    [7, 1, 8],
    [3, 9, 4],
    [3, 4, 2],
    [3, 2, 6],
    [3, 6, 8],
    [3, 8, 9],
    [4, 9, 5],
    [2, 4, 11],
    [6, 2, 10],
    [8, 6, 7],
    [9, 8, 1],
  ];
  for (let l = 0; l < level; l++) {
    const cache = new Map(),
      next = [];
    const middle = (a, b) => {
      const key = a < b ? a * 1e6 + b : b * 1e6 + a;
      if (!cache.has(key)) {
        const [ax, ay, az] = positions[a],
          [bx, by, bz] = positions[b],
          m = [ax + bx, ay + by, az + bz],
          len = Math.hypot(...m);
        cache.set(key, positions.push(m.map((v) => v / len)) - 1);
      }
      return cache.get(key);
    };
    for (const [a, b, c] of faces) {
      const ab = middle(a, b),
        bc = middle(b, c),
        ca = middle(c, a);
      next.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
    }
    faces = next;
  }
  return {
    positions: new Float32Array(positions.flat()),
    index: faces.flat(),
  };
}

// Malla con radio medio 1, normales suaves y color por vértice.
export function smallBodyGeometry(id, level = 5) {
  const p = shapeProfiles[id],
    sample = surfaceSampler(id),
    base = new Color(p.color);
  const sphere = icosphere(level),
    geometry = new BufferGeometry();
  geometry.setIndex(sphere.index);
  geometry.setAttribute(
    "position",
    new Float32BufferAttribute(sphere.positions, 3),
  );
  const position = geometry.attributes.position,
    colors = new Float32Array(position.count * 3),
    n = new Vector3();
  let total = 0;
  for (let i = 0; i < position.count; i++) {
    n.fromBufferAttribute(position, i).normalize();
    const { radius, albedo } = sample(n);
    n.multiplyScalar(radius);
    if (p.bend) n.y += p.bend * (n.x * n.x - 0.5);
    position.setXYZ(i, n.x, n.y, n.z);
    colors.set([base.r * albedo, base.g * albedo, base.b * albedo], i * 3);
    total += n.length();
  }
  const mean = total / position.count;
  for (let i = 0; i < position.count; i++)
    position.setXYZ(
      i,
      position.getX(i) / mean,
      position.getY(i) / mean,
      position.getZ(i) / mean,
    );
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}
