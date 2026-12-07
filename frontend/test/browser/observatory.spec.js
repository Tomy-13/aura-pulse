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
  for (const name of ["Clima", "EEI", "Imagen NASA", "Aviones"])
    await page.getByRole("button", { name, exact: true }).click();
  await expect(page.getByText("Captura 2026-12-01")).toBeVisible();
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
