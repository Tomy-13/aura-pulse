import {
  AmbientLight,
  Color,
  DirectionalLight,
  ShaderChunk,
  SRGBColorSpace,
  TextureLoader,
  Vector2,
  Vector3,
} from "three";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { subsolarPoint } from "./sun.js";

// Los ShaderMaterial que escriben colores ya en sRGB se ven más claros cuando el composer
// renderiza en un destino lineal: se convierten a lineal y se codifican según el destino.
export function linearOutput(material) {
  material.fragmentShader = material.fragmentShader.replace(
    /}\s*$/,
    "  gl_FragColor = sRGBTransferEOTF(gl_FragColor);\n  #include <colorspace_fragment>\n}",
  );
  material.needsUpdate = true;
}

// Iluminación realista del globo: el Sol en su posición real dibuja el terminador y las luces
// de ciudades solo aparecen en el lado nocturno.
// Conserva el MeshPhongMaterial de globe.gl para que globeImageUrl siga funcionando.
export function addEarthSurface(globe) {
  const loader = new TextureLoader();
  const sun = new DirectionalLight(0xfff4e6, 3.3);
  const toSun = new Vector3(1, 0, 0);
  const sunView = { value: new Vector3() };
  globe.lights([new AmbientLight(0x9db8e8, 0.65), sun]);

  const material = globe.globeMaterial();
  material.emissive = new Color(0xffc987);
  material.emissiveIntensity = 6;
  material.emissiveMap = loader.load("/maps/earth-night.jpg", (texture) => {
    texture.colorSpace = SRGBColorSpace;
    material.needsUpdate = true;
  });
  // Sin destello especular: Blue Marble es un compuesto de la NASA hecho sin destello solar, y
  // un reflejo sintético encima no corresponde a ningún dato. Con el globo cerca, cualquier
  // lóbulo Blinn-Phong se veía como una bola gris sobre el mar. El Fresnel de three (F90 = 1)
  // se quita en onBeforeCompile: con él, aun con especular 0, los ángulos rasantes subían
  // hacia el blanco y dejaban la misma mancha (el agua real tiene F0 ≈ 0,02).
  material.specular = new Color(0x000000);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.sunView = sunView;
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <bsdfs>",
      ShaderChunk.bsdfs.replace(
        "vec3 F = F_Schlick( specularColor, 1.0, dotVH );",
        "vec3 F = specularColor;",
      ),
    );
    // La textura nocturna trae un relieve tenue de los continentes: solo se conservan las luces.
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 sunView;")
      .replace(
        "#include <emissivemap_fragment>",
        "#include <emissivemap_fragment>\n" +
          "totalEmissiveRadiance *= smoothstep(0.035, 0.2, max(emissiveColor.r, max(emissiveColor.g, emissiveColor.b)));\n" +
          "totalEmissiveRadiance *= smoothstep(0.06, -0.14, dot(normal, sunView));",
      );
  };
  material.needsUpdate = true;

  const scene = globe.scene();
  let atmosphere = null;
  scene.onBeforeRender = (renderer, _scene, camera) => {
    sunView.value.copy(toSun).transformDirection(camera.matrixWorldInverse);
    if (!atmosphere) {
      scene.traverse((o) => {
        if (o.__globeObjType === "atmosphere") atmosphere = o;
      });
      if (atmosphere) linearOutput(atmosphere.material);
    }
  };

  const renderer = globe.renderer();
  const size = renderer.getSize(new Vector2());
  const bloom = new UnrealBloomPass(size, 0.4, 0.55, 0.86);
  // Con pasadas extra, el composer renderiza en un destino lineal: OutputPass aplica la conversión a sRGB.
  const output = new OutputPass();
  globe.postProcessingComposer().addPass(bloom);
  globe.postProcessingComposer().addPass(output);

  return {
    setTime(date) {
      const { lat, lng } = subsolarPoint(date);
      const p = globe.getCoords(lat, lng, 50);
      sun.position.set(p.x, p.y, p.z);
      toSun.set(p.x, p.y, p.z).normalize();
    },
    dispose() {
      scene.onBeforeRender = () => {};
      globe.postProcessingComposer().removePass(bloom);
      globe.postProcessingComposer().removePass(output);
      bloom.dispose();
      output.dispose();
      material.emissiveMap?.dispose();
    },
  };
}
