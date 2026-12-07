import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./test/browser",
  timeout: 120000,
  workers: 1,
  expect: {
    // Las referencias se generan y comparan en la imagen Docker de Playwright (npm run test:e2e:docker).
    toHaveScreenshot: {
      maxDiffPixelRatio: 0.01,
      threshold: 0.05,
      animations: "disabled",
      timeout: 30000,
    },
  },
  use: {
    baseURL: process.env.APP_URL || "http://127.0.0.1:5185",
    reducedMotion: "reduce",
    locale: "es-CL",
    timezoneId: "America/Santiago",
    launchOptions: { args: ["--enable-unsafe-swiftshader"] },
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1280, height: 800 } } },
    {
      name: "móvil",
      use: {
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
});
