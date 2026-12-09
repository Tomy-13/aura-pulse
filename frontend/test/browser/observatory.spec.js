import { test, expect } from "@playwright/test";
test("observación compartida desde Chile hasta el Sistema Solar", async ({
  page,
}) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page
    .locator('#country-list option[value="Chile"]')
    .waitFor({ state: "attached" });
  await page.getByLabel("Buscar país").fill("Chile");
  await page.getByRole("button", { name: "Ir", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Chile", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Reanudar giro" }),
  ).toBeVisible();
  await expect(page.locator(".globe canvas")).toBeVisible();
  await page.locator(".events button").first().click();
  await expect(page.locator(".detail")).toContainText("profundidad");
  const event = await page.locator(".detail h3").innerText();
  await expect(page).toHaveURL(/country=CHL/);
  const loaded = () =>
    page.evaluate(() =>
      performance.getEntriesByType("resource").map((e) => e.name),
    );
  expect((await loaded()).some((url) => /SolarView|orbit[.-]/.test(url))).toBe(
    false,
  );
  const fixedCamera = () => {
    const p = new URL(page.url()).searchParams;
    return ["lat", "lng", "altitude", "rotate"].map((k) => p.get(k));
  };
  await expect.poll(() => fixedCamera()[3]).toBe("0");
  const saved = fixedCamera();
  const updated = page.waitForResponse(
    (r) => r.url().includes("/layers/earthquakes?") && r.ok(),
  );
  await page.getByRole("button", { name: "Actualizar radar" }).click();
  await updated;
  expect(fixedCamera()).toEqual(saved);
  await expect(page.locator(".detail h3")).toHaveText(event);
  for (const name of ["Clima", "EEI", "Aviones"])
    await page.getByRole("button", { name, exact: true }).click();
  // La imagen NASA del día se retiró: no aportaba sobre el mosaico base.
  await expect(page.getByRole("button", { name: "Imagen NASA" })).toHaveCount(
    0,
  );
  await expect(page.getByRole("heading", { name: "Pronóstico" })).toBeVisible();
  await expect(page.getByText(/Época /)).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Aviones · Simulación" }),
  ).toBeVisible();
  await expect(page.locator(".detail h3")).toHaveText(event);
  await page
    .getByRole("button", { name: "Sistema Solar", exact: true })
    .click();
  await expect
    .poll(async () => (await loaded()).some((url) => url.includes("SolarView")))
    .toBe(true);
  const body = page.getByLabel("Cuerpo celeste");
  await body.selectOption("Mars");
  await expect(page.getByRole("heading", { name: "Marte" })).toBeVisible();
  await expect(page.locator(".solar-canvas canvas")).toBeVisible();
  await page.getByLabel("Fecha UTC").fill("2026-12-08T14:00");
  await page.getByRole("button", { name: "Avanzar reloj" }).click();
  await page.getByRole("button", { name: "Pausar reloj" }).click();
  await page.getByRole("button", { name: "Tierra", exact: true }).click();
  await expect(page.locator(".detail h3")).toHaveText(event);
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Chile", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".detail h3")).toHaveText(event);
  await expect(
    page.getByRole("button", { name: "EEI", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  expect(errors).toEqual([]);
});
test("un solo fondo: cada escena ocupa toda la vista detrás del panel", async ({
  page,
}) => {
  const frame = () => page.locator(".observatory").boundingBox();
  await page.goto("/?rotate=0&layers=");
  await page.locator("#country-list option").first().waitFor({
    state: "attached",
  });
  await expect(page.locator(".stars-canvas")).toHaveCount(0);
  await expect(page.locator(".globe canvas")).toHaveCount(1);
  await expect
    .poll(() => page.locator(".globe canvas").boundingBox())
    .toEqual(await frame());
  await page
    .getByRole("button", { name: "Sistema Solar", exact: true })
    .click();
  await expect(page.locator(".solar-canvas canvas")).toBeVisible();
  await expect
    .poll(() => page.locator(".solar-canvas canvas").boundingBox())
    .toEqual(await frame());
});

test("Sudán no pinta el resto del globo y el clic en el océano vuelve a la vista global", async ({
  page,
}) => {
  const atlantic = "lat=0&lng=-30&altitude=2&rotate=0&layers=";
  const open = async (extra = "") => {
    await page.goto("/?" + atlantic + extra);
    await page
      .locator('#country-list option[value="Sudán"]')
      .waitFor({ state: "attached" });
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(500);
  };
  // El globo se centra en el escenario visible, no en el lienzo, que ocupa toda la vista.
  const center = async () => {
    const box = await page.locator(".stage").boundingBox();
    return [box.x + box.width / 2, box.y + box.height / 2];
  };
  const ocean = async () => {
    const [x, y] = await center();
    const size = 24,
      clip = {
        x: x - size / 2,
        y: y - size / 2,
        width: size,
        height: size,
      };
    const png = (await page.screenshot({ clip })).toString("base64");
    return page.evaluate(async (src) => {
      const img = new Image();
      img.src = "data:image/png;base64," + src;
      await img.decode();
      const c = document.createElement("canvas");
      c.width = img.width;
      c.height = img.height;
      const g = c.getContext("2d");
      g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data,
        sum = [0, 0, 0];
      for (let i = 0; i < d.length; i += 4)
        for (let k = 0; k < 3; k++) sum[k] += d[i + k];
      return sum.map((v) => v / (d.length / 4));
    }, png);
  };
  await open();
  const plain = await ocean();
  await open("&country=SDN");
  await expect(
    page.getByRole("heading", { name: "Sudán", exact: true }),
  ).toBeVisible();
  const selected = await ocean();
  for (let k = 0; k < 3; k++)
    expect(Math.abs(selected[k] - plain[k])).toBeLessThan(8);
  await page.mouse.click(...(await center()));
  await expect(
    page.getByRole("heading", { name: "Explorar la Tierra" }),
  ).toBeVisible();
  const params = new URL(page.url()).searchParams;
  expect(params.get("country")).toBeNull();
  expect(["lat", "lng", "altitude"].map((k) => params.get(k))).toEqual([
    "8",
    "-30",
    "2.3",
  ]);
});

test("Sistema Solar a escala real por defecto, con alternancia a la didáctica", async ({
  page,
}) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const scale = () => new URL(page.url()).searchParams.get("scale");
  await page.goto("/?scene=solar&solarDate=2026-12-07T12:00:00.000Z");
  const real = page.getByRole("button", { name: "Escala real" }),
    didactic = page.getByRole("button", { name: "Escala didáctica" });
  await expect(real).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".solar-canvas canvas")).toBeVisible();
  // Sin parámetro, la dirección ya significa escala real.
  expect(scale()).toBeNull();
  await didactic.click();
  await expect(didactic).toHaveAttribute("aria-pressed", "true");
  await expect.poll(scale).toBe("didactic");
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Escala didáctica" }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Escala real" }).click();
  await expect.poll(scale).toBe("real");
  expect(errors).toEqual([]);
});

test("mapa del sismo: vuela a la zona, capas activables con atribución y vuelta al globo", async ({
  page,
  isMobile,
}) => {
  // La espera del mapa (hasta 90 s con render por software) más el resto de los pasos
  // superaba el límite global de 120 s en CI.
  test.setTimeout(240000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  const param = (k) => new URL(page.url()).searchParams.get(k);
  const map = (fn) =>
    page.evaluate(
      `(${fn})(document.querySelector(".quake-map-canvas").auraMap)`,
    );
  await page.goto("/?event=demo-015&rotate=0");
  await page.getByRole("button", { name: "Ver mapa del sismo" }).click();
  await expect(page.locator(".quake-map")).toHaveAttribute(
    "data-ready",
    "true",
    { timeout: 90000 },
  );
  expect(param("map")).toBe("1");
  // Accesibilidad: el foco entra al mapa y sus controles se anuncian en español.
  await expect(
    page.getByRole("region", { name: "Mapa del sismo" }),
  ).toBeFocused();
  await expect(page.getByRole("button", { name: "Acercar" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Zoom in" })).toHaveCount(0);
  // Llegada inclinada sobre el epicentro (Coquimbo, M 6,6).
  const camera = await map(
    "(m) => ({ pitch: m.getPitch(), lng: m.getCenter().lng, lat: m.getCenter().lat })",
  );
  expect(camera.pitch).toBeGreaterThan(55);
  expect(Math.abs(camera.lng + 71.25)).toBeLessThan(0.1);
  expect(Math.abs(camera.lat + 30.6)).toBeLessThan(0.1);
  // En pantallas estrechas las capas empiezan plegadas para no tapar el mapa.
  if (isMobile) await page.getByText("Capas del mapa", { exact: true }).click();
  const box = page.getByRole("group", { name: "Capas del mapa" });
  await expect(
    box.getByRole("checkbox", { name: /Satélite sin nubes/ }),
  ).toBeChecked();
  await expect(box.getByRole("checkbox", { name: /Imagen NASA/ })).toHaveCount(
    0,
  );
  await expect(
    box.getByRole("checkbox", { name: /Intensidad/ }),
  ).toBeDisabled();
  await expect(box).toContainText("indisponible en demostración");
  // Cada fuente aparece en la atribución.
  const credits = await map(
    "(m) => Object.values(m.getStyle().sources).map((s) => s.attribution).join(' ')",
  );
  for (const source of [
    "Mapterhorn",
    "Bird (2003)",
    "GEM GAF-DB",
    "EOxCloudless",
  ])
    expect(credits).toContain(source);
  // Las capas se apagan y encienden.
  await box.getByRole("checkbox", { name: /Fallas activas/ }).uncheck();
  expect(await map("(m) => m.getLayoutProperty('faults', 'visibility')")).toBe(
    "none",
  );
  await box.getByRole("checkbox", { name: /Relieve 3D/ }).uncheck();
  expect(await map("(m) => m.getTerrain()")).toBeNull();
  await box.getByRole("checkbox", { name: /Fallas activas/ }).check();
  expect(await map("(m) => m.getLayoutProperty('faults', 'visibility')")).toBe(
    "visible",
  );
  await page.getByRole("button", { name: "Volver al globo" }).click();
  await expect(page.locator(".quake-map")).toHaveCount(0);
  expect(param("map")).toBeNull();
  // Escape también cierra el mapa.
  await page.getByRole("button", { name: "Ver mapa del sismo" }).click();
  await expect(page.locator(".quake-map")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".quake-map")).toHaveCount(0);
  // Al cerrar, el foco vuelve al botón que abrió el mapa.
  await expect(
    page.getByRole("button", { name: "Ver mapa del sismo" }),
  ).toBeFocused();
  expect(errors).toEqual([]);
});
