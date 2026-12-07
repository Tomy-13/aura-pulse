import {
  BufferGeometry,
  Float32BufferAttribute,
  Points,
  ShaderMaterial,
  Vector3,
} from "three";

// The radar list is paginated. A single point cloud retains every epicenter in the selected interval.
export function addEarthquakeMarkers(globe, element, select) {
  const material = new ShaderMaterial({
    uniforms: { pixelRatio: { value: globe.renderer().getPixelRatio() } },
    transparent: true,
    depthWrite: false,
    vertexShader: `attribute float markerSize;uniform float pixelRatio;void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);gl_PointSize=markerSize*pixelRatio;}`,
    fragmentShader: `void main(){float r=length(gl_PointCoord-.5)*2.;if(r>1.)discard;vec3 c=mix(vec3(1.,.12,.19),vec3(1.,.52,.46),1.-smoothstep(0.,.45,r));gl_FragColor=sRGBTransferEOTF(vec4(c,1.-smoothstep(.65,1.,r)));
      #include <colorspace_fragment>
    }`,
  });
  const geometry = new BufferGeometry(),
    cloud = new Points(geometry, material);
  cloud.frustumCulled = false;
  cloud.raycast = () => {};
  cloud.renderOrder = 5;
  globe.scene().add(cloud);
  let rows = [],
    down;
  function update(data) {
    rows = data || [];
    const coords = new Float32Array(rows.length * 3),
      sizes = new Float32Array(rows.length);
    rows.forEach(([, lng, lat, mag], i) => {
      const p = globe.getCoords(lat, lng, 0.012);
      coords.set([p.x, p.y, p.z], i * 3);
      sizes[i] = Math.max(3.6, Math.min(11, 4.1 + (mag ?? 0) * 0.83));
    });
    geometry.dispose();
    geometry.setAttribute("position", new Float32BufferAttribute(coords, 3));
    geometry.setAttribute("markerSize", new Float32BufferAttribute(sizes, 1));
    geometry.setDrawRange(0, rows.length);
  }
  const vector = new Vector3();
  const start = (e) => {
    down = [e.clientX, e.clientY];
  };
  function click(e) {
    if (
      e.auraMarker ||
      e.button !== 0 ||
      !down ||
      Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5
    )
      return;
    const rect = element.getBoundingClientRect(),
      cam = globe.camera(),
      positions = geometry.getAttribute("position");
    let best = -1,
      nearest = e.pointerType === "touch" ? 10 : 6;
    for (let i = 0; i < rows.length; i++) {
      vector.fromBufferAttribute(positions, i);
      if (vector.dot(cam.position) < globe.getGlobeRadius() ** 2) continue;
      vector.project(cam);
      const d = Math.hypot(
        ((vector.x + 1) * rect.width) / 2 + rect.left - e.clientX,
        ((1 - vector.y) * rect.height) / 2 + rect.top - e.clientY,
      );
      if (d < nearest) {
        nearest = d;
        best = i;
      }
    }
    if (best >= 0) {
      e.auraMarker = true;
      select(rows[best][0]);
    }
  }
  element.addEventListener("pointerdown", start, true);
  element.addEventListener("pointerup", click, true);
  return {
    update,
    dispose() {
      element.removeEventListener("pointerdown", start, true);
      element.removeEventListener("pointerup", click, true);
      cloud.removeFromParent();
      geometry.dispose();
      material.dispose();
    },
  };
}
