import {
  AdditiveBlending,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Matrix4,
  Points,
  ShaderMaterial,
  Vector3,
} from "three";

// Cola ilustrativa de cometa en tres partes, en un marco local:
//   x: sentido opuesto al Sol, y: hacia atrás en la órbita (velocidad invertida).
// - Coma: nube brillante alrededor del núcleo.
// - Cola de iones: recta, estrecha y azul, empujada por el viento solar.
// - Cola de polvo: ancha, blanca cálida y curvada hacia atrás porque el polvo conserva
//   parte de la velocidad orbital.
// Las partículas se desplazan hacia fuera en el sombreador; `time` fijo detiene el flujo.
const kinds = [
  // cantidad, color sRGB, tamaño, alfa
  { count: 260, color: "#d8ecff", size: 0.6, alpha: 0.03 }, // coma
  { count: 1100, color: "#6fb4ff", size: 0.26, alpha: 0.045 }, // iones
  { count: 1500, color: "#ffe6c2", size: 0.62, alpha: 0.02 }, // polvo
];

function generator(seed) {
  let s = seed;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function gaussian(random) {
  const u = Math.max(random(), 1e-6),
    v = random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

// Atributos de partícula deterministas: tipo, fase a lo largo de la cola, desvío lateral.
export function tailParticles(seed = 67) {
  const random = generator(seed),
    kind = [],
    phase = [],
    lateral = [],
    tint = [],
    size = [],
    alpha = [];
  kinds.forEach((k, index) => {
    const color = new Color(k.color); // lineal
    for (let i = 0; i < k.count; i++) {
      kind.push(index);
      phase.push(random());
      // Los iones se agrupan en filamentos; el polvo y la coma son nubes gaussianas.
      const filament = index === 1 && random() < 0.55;
      const angle = filament
        ? Math.floor(random() * 5) * 1.2566 + gaussian(random) * 0.05
        : random() * 2 * Math.PI;
      const r = filament ? 0.6 + random() * 0.3 : Math.abs(gaussian(random));
      lateral.push(Math.cos(angle) * r, Math.sin(angle) * r);
      const shade = 0.75 + random() * 0.5;
      tint.push(color.r * shade, color.g * shade, color.b * shade);
      size.push(k.size * (0.6 + random() * 0.8));
      alpha.push(k.alpha * (0.6 + random() * 0.8));
    }
  });
  return { kind, phase, lateral, tint, size, alpha };
}

const vertexShader = `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute float kind;
attribute float phase;
attribute vec2 lateral;
attribute vec3 tint;
attribute float size;
attribute float alpha;
uniform float time;
uniform float strength;
uniform float pixels;
uniform float unit;
varying vec3 vTint;
varying float vAlpha;
void main() {
  float f = fract(phase + time * (kind < 0.5 ? 0.0 : kind < 1.5 ? 0.05 : 0.018));
  vec3 p;
  float fade;
  if (kind < 0.5) {
    // Coma: esfera difusa centrada en el núcleo, algo desplazada en sentido antisolar.
    p = vec3(0.12 + lateral.x * 0.08, lateral.y * 0.22, (phase - 0.5) * 0.44) * strength;
    fade = 1.0;
  } else if (kind < 1.5) {
    float len = 6.2 * strength;
    float s = f * len;
    float spread = 0.025 + 0.035 * s;
    p = vec3(s, lateral.x * spread, lateral.y * spread);
    fade = pow(1.0 - f, 1.6) * smoothstep(0.0, 0.04, f);
  } else {
    float len = 4.4 * strength;
    float s = f * len;
    float spread = 0.05 + 0.16 * s;
    p = vec3(s, 0.16 * s * s / max(strength, 0.2) + lateral.x * spread, lateral.y * spread * 0.55);
    fade = pow(1.0 - f, 1.2) * smoothstep(0.0, 0.06, f);
  }
  // unit lleva la cola a la escala de la escena (1 en la didáctica, UA en la real).
  vec4 mv = modelViewMatrix * vec4(p * unit, 1.0);
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
  // Tamaño en pantalla acotado: de cerca, la división por la profundidad lo dispararía.
  gl_PointSize = min(size * unit * pixels / max(-mv.z, 0.05 * unit), 64.0);
  vTint = tint;
  // Con la cámara junto al núcleo (dentro del volumen de la cola) los sprites no la
  // representan: la cola se desvanece entera y reaparece al alejarse.
  float nucleus = length((modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz);
  vAlpha = alpha * fade * min(1.0, strength * 1.5)
    * smoothstep(0.05 * unit, 0.5 * unit, nucleus)
    * smoothstep(0.02 * unit, 0.2 * unit, -mv.z);
}`;

const fragmentShader = `
#include <common>
#include <logdepthbuf_pars_fragment>
varying vec3 vTint;
varying float vAlpha;
void main() {
  #include <logdepthbuf_fragment>
  vec2 c = gl_PointCoord - 0.5;
  float a = exp(-dot(c, c) * 14.0) * vAlpha;
  if (a < 0.002) discard;
  gl_FragColor = vec4(vTint * a, 1.0);
  #include <colorspace_fragment>
}`;

export function createCometTail(pixelRatio = 1) {
  const data = tailParticles(),
    geometry = new BufferGeometry(),
    count = data.kind.length;
  // Posición ficticia: el sombreador calcula la posición real.
  geometry.setAttribute(
    "position",
    new Float32BufferAttribute(new Float32Array(count * 3), 3),
  );
  geometry.setAttribute("kind", new Float32BufferAttribute(data.kind, 1));
  geometry.setAttribute("phase", new Float32BufferAttribute(data.phase, 1));
  geometry.setAttribute("lateral", new Float32BufferAttribute(data.lateral, 2));
  geometry.setAttribute("tint", new Float32BufferAttribute(data.tint, 3));
  geometry.setAttribute("size", new Float32BufferAttribute(data.size, 1));
  geometry.setAttribute("alpha", new Float32BufferAttribute(data.alpha, 1));
  const material = new ShaderMaterial({
    uniforms: {
      time: { value: 0 },
      strength: { value: 1 },
      pixels: { value: 160 * pixelRatio },
      unit: { value: 1 },
    },
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  const points = new Points(geometry, material);
  points.frustumCulled = false;
  points.raycast = () => {};
  const x = new Vector3(),
    y = new Vector3(),
    z = new Vector3(),
    basis = new Matrix4();
  return {
    object: points,
    // nucleus: posición del núcleo; velocity: dirección del movimiento orbital;
    // strength: actividad entre 0 y 1 según la distancia al Sol.
    // unit: tamaño de la cola en unidades de la escena (1 = escala didáctica).
    update({ nucleus, velocity, strength, unit = 1 }) {
      points.visible = strength > 0;
      if (!points.visible) return;
      x.copy(nucleus).normalize(); // el Sol está en el origen
      // y: velocidad invertida sin su componente radial.
      y.copy(velocity).negate();
      y.addScaledVector(x, -y.dot(x));
      if (y.lengthSq() < 1e-12) y.set(0, 1, 0).cross(x);
      y.normalize();
      z.crossVectors(x, y);
      basis.makeBasis(x, y, z);
      points.position.copy(nucleus);
      points.quaternion.setFromRotationMatrix(basis);
      material.uniforms.strength.value = strength;
      material.uniforms.unit.value = unit;
    },
    // Segundos del flujo de partículas; un valor fijo deja la cola quieta.
    setTime(seconds) {
      material.uniforms.time.value = seconds;
    },
    resize(height) {
      material.uniforms.pixels.value = height * 0.21 * pixelRatio;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
