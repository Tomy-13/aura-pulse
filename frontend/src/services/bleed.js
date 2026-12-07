// Un único fondo: el lienzo WebGL de cada escena ocupa toda la vista, detrás de la cabecera
// y del panel. `host` se coloca dentro del escenario, pero se extiende hasta los bordes de
// `.observatory`. `layout` recibe el tamaño del lienzo y el desplazamiento entre su centro y
// el del escenario visible, para que la cámara centre la escena en el área libre.
export function bleedCanvas(host, layout) {
  const stage = host.closest(".stage") || host.parentElement,
    frame = host.closest(".observatory") || stage;
  function update() {
    const f = frame.getBoundingClientRect(),
      s = stage.getBoundingClientRect();
    Object.assign(host.style, {
      top: `${f.top - s.top}px`,
      left: `${f.left - s.left}px`,
      right: `${s.right - f.right}px`,
      bottom: `${s.bottom - f.bottom}px`,
    });
    layout({
      width: f.width,
      height: f.height,
      stageHeight: s.height,
      dx: s.left + s.width / 2 - (f.left + f.width / 2),
      dy: s.top + s.height / 2 - (f.top + f.height / 2),
    });
  }
  const observer = new ResizeObserver(update);
  observer.observe(frame);
  observer.observe(stage);
  update();
  return () => observer.disconnect();
}

// Campo de visión vertical para el lienzo completo que conserva el encuadre del escenario:
// la altura del escenario abarca el mismo ángulo `stageFov` que cuando el lienzo medía eso.
export function bleedFov(stageFov, { height, stageHeight }) {
  const half = (stageFov * Math.PI) / 360;
  const scale = height / Math.max(stageHeight, 1);
  return (Math.atan(Math.tan(half) * scale) * 360) / Math.PI;
}

// Desplaza la proyección para que el centro óptico quede en el centro del escenario.
export function centerOnStage(camera, stageFov, view) {
  const { width, height, dx, dy } = view;
  camera.fov = bleedFov(stageFov, view);
  camera.setViewOffset(width, height, -dx, -dy, width, height);
}
