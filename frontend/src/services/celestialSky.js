import {
  BackSide,
  Mesh,
  ShaderMaterial,
  SphereGeometry,
  TextureLoader,
} from "three";

// An equirectangular sky at optical infinity. Dragging rotates the view; translating or zooming never moves the stars nearer.
export function addCelestialSky(scene) {
  const texture = new TextureLoader().load("/maps/star-sky.jpg");
  const material = new ShaderMaterial({
    uniforms: { sky: { value: texture } },
    side: BackSide,
    depthTest: false,
    depthWrite: false,
    vertexShader: `varying vec2 st; void main(){st=uv;vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);gl_Position=p.xyww;}`,
    fragmentShader: `uniform sampler2D sky;varying vec2 st;void main(){
      vec3 stars=texture2D(sky,st).rgb;
      gl_FragColor=sRGBTransferEOTF(vec4(vec3(.042,.027,.067)+stars*vec3(.81,.73,.92),1.));
      #include <colorspace_fragment>
    }`,
  });
  const dome = new Mesh(new SphereGeometry(1, 64, 32), material);
  dome.frustumCulled = false;
  dome.renderOrder = -10000;
  dome.raycast = () => {};
  scene.add(dome);
  return () => {
    dome.removeFromParent();
    dome.geometry.dispose();
    material.dispose();
    texture.dispose();
  };
}
