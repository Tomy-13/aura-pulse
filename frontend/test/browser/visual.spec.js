import { test, expect } from "@playwright/test";

// Referencias visuales sobre el modo demo (AURA_DEMO=1, reloj fijo en 2026-12-07 12:00 UTC).
// Regenerar con: npm run test:e2e:docker -- visual --update-snapshots
async function settle(page, url, ready = "#country-list option") {
  await page.goto(url);
  const context = await page.request.get("/api/v1/context");
  expect(
    (await context.json()).demo,
    "las referencias requieren AURA_DEMO=1",
  ).toBe(true);
  await page.locator(ready).first().waitFor({ state: "attached" });
  await page.waitForLoadState("networkidle");
}

test("vista global de la Tierra", async ({ page }) => {
  await settle(page, "/?rotate=0");
  await expect(page).toHaveScreenshot("tierra-global.png");
});

test("Chile seleccionado", async ({ page }) => {
  await settle(page, "/?country=CHL&rotate=0");
  await expect(
    page.getByRole("heading", { name: "Chile", exact: true }),
  ).toBeVisible();
  await expect(page).toHaveScreenshot("tierra-chile.png");
});

test("lado nocturno con luces de ciudades", async ({ page }) => {
  // 12:00 UTC: Asia oriental ya está de noche y el terminador cruza el océano Índico.
  await settle(page, "/?rotate=0&lat=25&lng=100&altitude=2.2&layers=");
  await expect(page).toHaveScreenshot("tierra-noche.png");
});

test("hover eleva el país y muestra su nombre", async ({ page, isMobile }) => {
  test.skip(isMobile, "sin hover en pantallas táctiles");
  await settle(page, "/?rotate=0&layers=");
  const box = await page.locator(".stage").boundingBox();
  // Brasil, con la cámara por defecto (lat -30, lng -70) centrada en el escenario.
  await page.mouse.move(
    box.x + box.width / 2 + 63,
    box.y + box.height / 2 - 101,
  );
  await expect(page.getByText("Brasil", { exact: true })).toBeVisible();
  await expect(page).toHaveScreenshot("tierra-hover.png");
});

test("Sistema Solar", async ({ page }) => {
  await settle(
    page,
    "/?scene=solar&solarDate=2026-12-07T12:00:00.000Z",
    ".solar-canvas canvas",
  );
  await expect(page.locator(".solar-canvas canvas")).toBeVisible();
  await expect(page).toHaveScreenshot("sistema-solar.png");
});

test("asteroide con relieve: 4 Vesta", async ({ page }) => {
  await settle(
    page,
    "/?scene=solar&body=Vesta&solarDate=2026-12-07T12:00:00.000Z",
    ".solar-canvas canvas",
  );
  await expect(page.getByRole("heading", { name: "4 Vesta" })).toBeVisible();
  await expect(page).toHaveScreenshot("asteroide-vesta.png");
});

test("cometa 67P con coma y colas cerca del perihelio", async ({ page }) => {
  await settle(
    page,
    "/?scene=solar&scale=didactic&body=Churyumov&solarDate=2028-03-20T00:00:00.000Z",
    ".solar-canvas canvas",
  );
  await expect(
    page.getByRole("heading", { name: "67P/Churyumov-Gerasimenko" }),
  ).toBeVisible();
  await expect(page).toHaveScreenshot("cometa-67p.png");
});

test("Sistema Solar a escala didáctica", async ({ page }) => {
  await settle(
    page,
    "/?scene=solar&scale=didactic&solarDate=2026-12-07T12:00:00.000Z",
    ".solar-canvas canvas",
  );
  await expect(page).toHaveScreenshot("sistema-solar-didactico.png");
});

test("Júpiter a escala real", async ({ page }) => {
  await settle(
    page,
    "/?scene=solar&body=Jupiter&solarDate=2026-12-07T12:00:00.000Z",
    ".solar-canvas canvas",
  );
  await expect(page.getByRole("heading", { name: "Júpiter" })).toBeVisible();
  await expect(page).toHaveScreenshot("jupiter-escala-real.png");
});

test("mapa del sismo en 3D sobre Coquimbo", async ({ page }) => {
  await page.goto("/?event=demo-015&map=1&rotate=0");
  await expect(page.locator(".quake-map")).toHaveAttribute(
    "data-ready",
    "true",
    { timeout: 90000 },
  );
  // Solo el mapa: el panel lateral se desplaza hasta la ficha y su posición depende de
  // cuándo termina de cargar el radar.
  await expect(page.locator(".quake-map")).toHaveScreenshot(
    "mapa-sismo-coquimbo.png",
  );
});
