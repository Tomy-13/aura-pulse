import {
  AdditiveBlending,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Points,
  ShaderMaterial,
  Vector3,
} from "three";

// A escala real casi todos los cuerpos miden menos de un píxel. Cada uno tiene una baliza:
// un punto de su color con tamaño fijo en pantalla, que se desvanece cuando el disco real
// del cuerpo ya se ve (radio aparente de 2 a 6 píxeles).

// Radio aparente en píxeles de una esfera de radio `radius` a distancia `distance`.
export function apparentRadius(radius, distance, fovDegrees, viewHeight) {
  const focal = viewHeight / 2 / Math.tan((fovDegrees * Math.PI) / 360);
  return (radius / Math.max(distance, 1e-12)) * focal;
}

// Opacidad de la baliza según el radio aparente del cuerpo.
export function beaconAlpha(pixelRadius) {
  const t = Math.min(1, Math.max(0, (pixelRadius - 2) / 4));
  return 1 - t * t * (3 - 2 * t);
}

const vertexShader = `
attribute float size;
attribute float alpha;
attribute vec3 tint;
uniform float pixelRatio;
varying vec3 vTint;
varying float vAlpha;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = size * pixelRatio;
  vTint = tint;
  vAlpha = alpha;
}`;

const fragmentShader = `
varying vec3 vTint;
varying float vAlpha;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r2 = dot(c, c) * 4.0;
  float a = (exp(-r2 * 7.0) + 0.35 * exp(-r2 * 2.0)) * vAlpha;
  if (a < 0.003) discard;
  gl_FragColor = vec4(vTint * a, 1.0);
  #include <colorspace_fragment>
}`;

// entries: [{ id, color (sRGB), size (px) }]
export function createBeacons(entries, pixelRatio = 1) {
  const n = entries.length,
    geometry = new BufferGeometry(),
    position = new Float32BufferAttribute(new Float32Array(n * 3), 3),
    alpha = new Float32BufferAttribute(new Float32Array(n), 1),
    tint = new Float32Array(n * 3),
    size = new Float32Array(n);
  entries.forEach((e, i) => {
    const c = new Color(e.color); // lineal
    tint.set([c.r, c.g, c.b], i * 3);
    size[i] = e.size;
  });
  geometry.setAttribute("position", position);
  geometry.setAttribute("alpha", alpha);
  geometry.setAttribute("tint", new Float32BufferAttribute(tint, 3));
  geometry.setAttribute("size", new Float32BufferAttribute(size, 1));
  const material = new ShaderMaterial({
    uniforms: { pixelRatio: { value: pixelRatio } },
    vertexShader,
    fragmentShader,
    depthTest: false,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  const points = new Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = 10;
  points.raycast = () => {};
  const world = new Vector3();
  return {
    object: points,
    // bodies: Map id → { position: Vector3, radius }; devuelve el radio aparente por id.
    update(bodies, camera, viewHeight) {
      const apparent = new Map();
      entries.forEach((e, i) => {
        const body = bodies.get(e.id);
        world.copy(body.position);
        position.setXYZ(i, world.x, world.y, world.z);
        const r = apparentRadius(
          body.radius,
          world.distanceTo(camera.position),
          camera.fov,
          viewHeight,
        );
        apparent.set(e.id, r);
        alpha.setX(i, beaconAlpha(r));
      });
      position.needsUpdate = true;
      alpha.needsUpdate = true;
      return apparent;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
