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

test("Sistema Solar", async ({ page }) => {
  await settle(
    page,
    "/?scene=solar&solarDate=2026-12-07T12:00:00.000Z",
    ".solar-canvas canvas",
  );
  await expect(page.locator(".solar-canvas canvas")).toBeVisible();
  await expect(page).toHaveScreenshot("sistema-solar.png");
});
