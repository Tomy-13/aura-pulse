import {
  AdditiveBlending,
  BackSide,
  BufferGeometry,
  Float32BufferAttribute,
  Matrix3,
  Mesh,
  Points,
  ShaderMaterial,
  SphereGeometry,
  TextureLoader,
} from "three";

// Cielo en el infinito óptico, en dos capas:
// - Estrellas del Yale Bright Star Catalog (≈9.100, hasta magnitud 6,5) como puntos
//   nítidos a la resolución nativa de la pantalla, con brillo por magnitud y color por B−V.
// - Resplandor de la Vía Láctea: la textura equirectangular en coordenadas galácticas,
//   consultada con la dirección real de cada píxel y suavizada (textureLod) para que sus
//   estrellas incrustadas no compitan con las del catálogo.
// Girar la vista mueve el cielo; trasladarse o acercarse nunca acerca las estrellas.

// Ecuatorial J2000 → galáctico (IAU, filas): x hacia el centro galáctico, z al polo norte.
export const equatorialToGalactic = [
  -0.0548755604, -0.8734370902, -0.4838350155, 0.4941094279, -0.44482963,
  0.7469822445, -0.867666149, -0.1980763734, 0.4559837762,
];

// Coordenadas galácticas (grados) de un vector ecuatorial unitario.
export function galactic([x, y, z]) {
  const m = equatorialToGalactic,
    gx = m[0] * x + m[1] * y + m[2] * z,
    gy = m[3] * x + m[4] * y + m[5] * z,
    gz = m[6] * x + m[7] * y + m[8] * z;
  return {
    l: ((Math.atan2(gy, gx) * 180) / Math.PI + 360) % 360,
    b: (Math.asin(Math.max(-1, Math.min(1, gz))) * 180) / Math.PI,
  };
}

// Vector ecuatorial unitario de una ascensión recta y declinación en grados.
export function equatorial(raDeg, decDeg) {
  const a = (raDeg * Math.PI) / 180,
    d = (decDeg * Math.PI) / 180;
  return [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)];
}

// Color sRGB aproximado de una estrella según su índice B−V: temperatura por la fórmula
// de Ballesteros (2012) y aproximación de cuerpo negro de Tanner Helland.
export function starColor(bv) {
  const t = 4600 * (1 / (0.92 * bv + 1.7) + 1 / (0.92 * bv + 0.62));
  const k = t / 100,
    clamp = (v) => Math.min(255, Math.max(0, v)) / 255;
  const r = k <= 66 ? 255 : 329.698727446 * (k - 60) ** -0.1332047592;
  const g =
    k <= 66
      ? 99.4708025861 * Math.log(k) - 161.1195681661
      : 288.1221695283 * (k - 60) ** -0.0755148492;
  const b =
    k >= 66
      ? 255
      : k <= 19
        ? 0
        : 138.5177312231 * Math.log(k - 10) - 305.0447927307;
  return [clamp(r), clamp(g), clamp(b)];
}

const domeVertex = `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  gl_Position = p.xyww;
}`;

const domeFragment = `
uniform sampler2D sky;
uniform mat3 toEquatorial;
uniform mat3 toGalactic;
varying vec3 vDir;
void main() {
  vec3 g = toGalactic * (toEquatorial * normalize(vDir));
  float l = atan(g.y, g.x);
  float b = asin(clamp(g.z, -1.0, 1.0));
  // La textura crece en longitud hacia la izquierda y tiene el sur arriba.
  vec2 uv = vec2(fract(0.5 - l / 6.2831853), 0.5 - b / 3.1415927);
  // Nivel de mip fijo: suaviza las estrellas incrustadas y evita la costura del atan.
  vec3 glow = textureLod(sky, uv, 2.2).rgb;
  gl_FragColor = sRGBTransferEOTF(vec4(vec3(0.034, 0.024, 0.056) + glow * vec3(1.7, 1.6, 1.85), 1.0));
  #include <colorspace_fragment>
}`;

const starVertex = `
attribute float magnitude;
attribute vec3 tint;
uniform mat3 toWorld;
uniform float pixelRatio;
varying vec3 vTint;
varying float vLight;
void main() {
  vec3 dir = toWorld * position;
  vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * dir, 1.0);
  gl_Position = p.xyww;
  // 0 para la magnitud límite (6,5) y 1 para Sirio (−1,46).
  float t = clamp((6.5 - magnitude) / 7.96, 0.0, 1.0);
  gl_PointSize = (1.8 + 8.5 * pow(t, 2.0)) * pixelRatio;
  vLight = 0.42 + 1.25 * pow(t, 1.1);
  vTint = tint;
}`;

const starFragment = `
varying vec3 vTint;
varying float vLight;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r2 = dot(c, c) * 4.0;
  float a = (exp(-r2 * 9.0) + 0.26 * exp(-r2 * 2.2)) * vLight;
  if (a < 0.004) discard;
  gl_FragColor = vec4(sRGBTransferEOTF(vec4(vTint, 1.0)).rgb * a, 1.0);
  #include <colorspace_fragment>
}`;

function transpose(m) {
  return [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
}

export function addCelestialSky(scene, { pixelRatio = 1 } = {}) {
  const texture = new TextureLoader().load("/maps/star-sky.jpg");
  const toWorld = new Matrix3(),
    toEquatorial = new Matrix3();
  const domeMaterial = new ShaderMaterial({
    uniforms: {
      sky: { value: texture },
      toEquatorial: { value: toEquatorial },
      toGalactic: { value: new Matrix3().set(...equatorialToGalactic) },
    },
    side: BackSide,
    depthTest: false,
    depthWrite: false,
    vertexShader: domeVertex,
    fragmentShader: domeFragment,
  });
  const dome = new Mesh(new SphereGeometry(1, 64, 32), domeMaterial);
  dome.frustumCulled = false;
  dome.renderOrder = -10000;
  dome.raycast = () => {};
  scene.add(dome);

  const starMaterial = new ShaderMaterial({
    uniforms: {
      toWorld: { value: toWorld },
      pixelRatio: { value: pixelRatio },
    },
    depthTest: false,
    depthWrite: false,
    // Sin `transparent`: se dibuja en la pasada opaca, justo después de la cúpula y antes
    // del globo, que la tapa. En la pasada transparente quedaría encima de la Tierra.
    blending: AdditiveBlending,
    vertexShader: starVertex,
    fragmentShader: starFragment,
  });
  const starGeometry = new BufferGeometry();
  const stars = new Points(starGeometry, starMaterial);
  stars.frustumCulled = false;
  stars.renderOrder = -9999;
  stars.raycast = () => {};
  scene.add(stars);

  let live = true;
  fetch("/maps/bright-stars.json")
    .then((r) => r.json())
    .then(({ stars: flat }) => {
      if (!live) return;
      const n = flat.length / 4,
        position = new Float32Array(n * 3),
        magnitude = new Float32Array(n),
        tint = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        const [ra, dec, mag, bv] = flat.slice(i * 4, i * 4 + 4);
        position.set(equatorial(ra, dec), i * 3);
        magnitude[i] = mag;
        tint.set(starColor(bv), i * 3);
      }
      starGeometry.setAttribute(
        "position",
        new Float32BufferAttribute(position, 3),
      );
      starGeometry.setAttribute(
        "magnitude",
        new Float32BufferAttribute(magnitude, 1),
      );
      starGeometry.setAttribute("tint", new Float32BufferAttribute(tint, 3));
    })
    .catch(() => {});

  return {
    // Matriz por filas ecuatorial J2000 → espacio de la escena.
    setFrame(rows) {
      toWorld.set(...rows);
      toEquatorial.set(...transpose(rows));
    },
    dispose() {
      live = false;
      dome.removeFromParent();
      stars.removeFromParent();
      dome.geometry.dispose();
      domeMaterial.dispose();
      starGeometry.dispose();
      starMaterial.dispose();
      texture.dispose();
    },
  };
}
