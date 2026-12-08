import { test, expect } from "@playwright/test";

// Cambiar de escena y abrir el mapa del sismo crea y destruye renderizadores WebGL. Este test
// comprueba que se liberan: el heap (tras forzar la recolección por CDP) no crece con los ciclos
// y no quedan contextos WebGL vivos de escenas cerradas.
test.skip(
  ({ isMobile }) => isMobile,
  "La medición de memoria basta en escritorio",
);

test.setTimeout(300000);
test("cambiar de escena y abrir el mapa no acumula memoria ni contextos WebGL", async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.__gl = { created: 0, lost: 0 };
    const original = HTMLCanvasElement.prototype.getContext;
    const seen = new WeakSet();
    HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
      const ctx = original.call(this, type, ...rest);
      if (ctx && /webgl/.test(type) && !seen.has(ctx)) {
        seen.add(ctx);
        window.__gl.created++;
        this.addEventListener("webglcontextlost", () => window.__gl.lost++);
      }
      return ctx;
    };
  });
  const cdp = await page.context().newCDPSession(page);
  const heapMB = async () => {
    for (let i = 0; i < 3; i++) await cdp.send("HeapProfiler.collectGarbage");
    const { usedSize } = await cdp.send("Runtime.getHeapUsage");
    return usedSize / 1e6;
  };
  await page.goto("/?event=demo-000");
  await expect(page.locator(".globe canvas")).toBeVisible();
  await expect(page.locator(".quake-card")).toContainText("profundidad");

  const cycle = async () => {
    await page.getByRole("button", { name: "Sistema Solar" }).click();
    await expect(page.locator(".solar-canvas canvas")).toBeVisible();
    await page.waitForTimeout(1500);
    await page.getByRole("button", { name: "Tierra" }).click();
    await expect(page.locator(".globe canvas")).toBeVisible();
    await page.locator(".events button").first().click();
    await page.getByRole("button", { name: "Ver mapa del sismo" }).click();
    // Basta con que el mapa cree su contexto y pinte: esperar el reposo total (todas las
    // teselas con terreno) tarda ~35 s con render por software y no cambia la medición.
    await expect(
      page.locator(".quake-map canvas.maplibregl-canvas"),
    ).toBeVisible({ timeout: 30000 });
    await page.waitForTimeout(3000);
    await page.keyboard.press("Escape");
    await expect(page.locator(".quake-map")).toHaveCount(0);
    await page.waitForTimeout(1500);
  };

  // Calentamiento: el primer ciclo carga módulos, texturas y teselas que quedan en caché.
  await cycle();
  await cycle();
  const base = await heapMB();
  for (let i = 0; i < 3; i++) await cycle();
  const after = await heapMB();
  const gl = await page.evaluate(() => window.__gl);
  console.log(
    `heap ${base.toFixed(1)} → ${after.toFixed(1)} MB; WebGL creados ${gl.created}, perdidos ${gl.lost}`,
  );
  // Cada ciclo crea tres contextos (Sistema Solar, globo, mapa). Una fuga por ciclo sumaría
  // decenas de MB en tres ciclos; se admite el ruido del recolector.
  expect(after - base).toBeLessThan(12);
  // Solo el globo visible conserva su contexto.
  expect(gl.created - gl.lost).toBeLessThanOrEqual(1);
});
