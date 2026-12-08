// Los mosaicos diarios de MODIS traen negro puro donde el satélite no pasó (franjas entre
// órbitas, polos y la parte del día aún sin observar). Se tratan como «sin datos»: el
// mapa base se ve debajo en vez de una mancha negra sobre la Tierra.

// Rango del canal máximo (sRGB, 0-1) en que un píxel pasa de «sin datos» a «con datos».
// El ruido de la compresión JPEG alrededor del negro puro queda bajo el límite inferior.
export const NO_DATA = [4 / 255, 12 / 255];

export function dataAlpha(r, g, b) {
  const peak = Math.max(r, g, b) / 255;
  const t = Math.min(
    1,
    Math.max(0, (peak - NO_DATA[0]) / (NO_DATA[1] - NO_DATA[0])),
  );
  return t * t * (3 - 2 * t);
}

const srgbToLinear = (c) =>
  c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;

// Mismo umbral que dataAlpha, pero sobre el color lineal que ve el sombreador.
export function noDataGlsl() {
  const [low, high] = NO_DATA.map(srgbToLinear);
  return (
    "float auraPeak = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));\n" +
    "diffuseColor.a *= smoothstep(" +
    low.toFixed(6) +
    ", " +
    high.toFixed(6) +
    ", auraPeak);\n" +
    "if (diffuseColor.a < 0.01) discard;"
  );
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("No se pudo cargar " + url));
    image.src = url;
  });
}

// Textura única (modo demostración): la captura se dibuja sobre el mapa base y devuelve una URL
// de objeto. Quien la use debe liberarla con URL.revokeObjectURL.
export async function compositeOverBase(baseUrl, overlayUrl) {
  const [base, overlay] = await Promise.all([
    loadImage(baseUrl),
    loadImage(overlayUrl),
  ]);
  const mask = document.createElement("canvas");
  mask.width = overlay.naturalWidth;
  mask.height = overlay.naturalHeight;
  const maskContext = mask.getContext("2d", { willReadFrequently: true });
  maskContext.drawImage(overlay, 0, 0);
  const pixels = maskContext.getImageData(0, 0, mask.width, mask.height);
  const data = pixels.data;
  for (let i = 0; i < data.length; i += 4)
    data[i + 3] = Math.round(
      255 * dataAlpha(data[i], data[i + 1], data[i + 2]),
    );
  maskContext.putImageData(pixels, 0, 0);
  const out = document.createElement("canvas");
  out.width = base.naturalWidth;
  out.height = base.naturalHeight;
  const context = out.getContext("2d");
  context.drawImage(base, 0, 0);
  context.imageSmoothingQuality = "high";
  context.drawImage(mask, 0, 0, out.width, out.height);
  const blob = await new Promise((resolve) =>
    out.toBlob(resolve, "image/jpeg", 0.92),
  );
  if (!blob) throw new Error("No se pudo componer la imagen");
  return URL.createObjectURL(blob);
}

// Mosaicos por teselas (globe.gl con globeTileEngineUrl): el motor de teselas oculta la esfera
// base y pinta cada tesela con un material opaco. Aquí se mantiene visible la esfera base y se
// hace transparente el negro de cada tesela, con un pequeño desplazamiento de profundidad para
// que la tesela quede sobre la esfera.
export function addImageryBlend(globe) {
  const glsl = noDataGlsl();
  let raf = 0;
  function patch(material) {
    if (material.userData.auraBlend || !material.map) return;
    material.userData.auraBlend = true;
    material.transparent = true;
    material.depthWrite = false;
    material.polygonOffset = true;
    material.polygonOffsetFactor = -2;
    material.polygonOffsetUnits = -2;
    material.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <map_fragment>",
        "#include <map_fragment>\n" + glsl,
      );
    };
    material.customProgramCacheKey = () => "aura-nasa-blend";
    material.needsUpdate = true;
  }
  let group = null;
  function tick() {
    raf = requestAnimationFrame(tick);
    if (!group)
      globe.scene().traverse((o) => {
        if (o.__globeObjType === "globe") group = o;
      });
    const [base, tiles] = group?.children ?? [];
    if (!base || !tiles?.visible) return;
    base.visible = true;
    for (const tile of tiles.children)
      if (tile.isMesh && tile.material) patch(tile.material);
  }
  raf = requestAnimationFrame(tick);
  return { dispose: () => cancelAnimationFrame(raf) };
}
