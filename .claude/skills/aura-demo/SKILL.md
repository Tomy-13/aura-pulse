---
name: aura-demo
description: Levanta Aura Pulse en modo demo (reloj fijo, datos locales) y saca capturas con Playwright en la imagen Docker oficial. Úsala para ver un cambio visual en la app, comparar contra las capturas de referencia o regenerarlas.
---

# Aura Pulse en modo demo

## 1. Levantar el stack

Desde la raíz del repositorio. El proyecto y los puertos son los que esperan los tests.

```bash
export COMPOSE_PROJECT_NAME=aura-demo AURA_DEMO=1 WEB_PORT=5185 API_PORT=3015
docker compose up -d --build
docker compose ps -a                      # prepare debe terminar con código 0
curl -fsS http://127.0.0.1:5185/api/v1/context
```

La respuesta debe incluir `"demo":true` y `"now":"2026-12-07T12:00:00.000Z"`.

- Si el puerto 5185 ya responde, el stack u otro servidor de Vite ya está corriendo. Comprueba con `/api/v1/context` que está en modo demo antes de usarlo.
- Para iterar en Vue con recarga en caliente, deja el API en Docker y sirve el frontend desde el host con Node 22: `cd frontend && API_TARGET=http://127.0.0.1:3015 npm run dev -- --port 5185 --strictPort`. Detén antes el servicio `frontend` de Compose para liberar el puerto.
- Si cambiaste la importación de países o los datos de `backend/data/`, ejecuta `docker compose exec api bin/rails aura:prepare`.

## 2. Comparar con las referencias

```bash
cd frontend
APP_URL=http://127.0.0.1:5185 npm run test:e2e:docker -- visual
```

- El script ejecuta `npx playwright test` dentro de `mcr.microsoft.com/playwright:v<versión de @playwright/test>-noble` con `--network host`, para que el contenedor alcance el puerto 5185 del host.
- Las referencias están en `frontend/test/browser/visual.spec.js-snapshots/`.
- Si una captura falla, la imagen esperada, la actual y el diff quedan en `frontend/test-results/<test>/`. Ábrelas con Read antes de decidir.
- Si el cambio visual es intencional, regenera con `npm run test:e2e:docker -- visual --update-snapshots`, revisa cada PNG nuevo con Read y haz commit de las imágenes junto con el cambio.
- No generes referencias con `npm run test:e2e` en el host: el render WebGL y las fuentes difieren y CI las compararía en Docker.

## 3. Capturas puntuales

Para ver un estado concreto sin crear una referencia, escribe un script temporal en el scratchpad y ejecútalo en la misma imagen. Montar el scratchpad en `/shots` mantiene la salida fuera del repositorio. `--network host` hace que `127.0.0.1:5185` sea el host.

```bash
docker run --rm --network host --ipc host --user "$(id -u):$(id -g)" -e HOME=/tmp \
  -v "$PWD/frontend":/work -v "<scratchpad>":/shots -w /work \
  mcr.microsoft.com/playwright:v<versión>-noble node /shots/shot.mjs
```

```js
// /shots/shot.mjs: fuera de /work, así que importa Playwright por ruta absoluta
import { chromium } from "/work/node_modules/@playwright/test/index.mjs";
const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
const page = await browser.newPage({
  viewport: { width: 1280, height: 800 },
  deviceScaleFactor: 2,
  reducedMotion: "reduce",
  locale: "es-CL",
  timezoneId: "America/Santiago",
});
await page.goto("http://127.0.0.1:5185/?country=CHL&rotate=0");
await page.locator("#country-list option").first().waitFor({ state: "attached" });
await page.waitForLoadState("networkidle");
await page.screenshot({ path: "/shots/chile.png" });
await browser.close();
```

- Usa `deviceScaleFactor: 2` para capturas que verá una persona y 1 para las que solo revises tú.
- Los parámetros de URL de `readObservation` (`frontend/src/services/observation.js`) fijan escena, país, cámara (`lat`, `lng`, `altitude`), `rotate=0`, capas (`layers=`) y fechas. Con ellos cada captura es reproducible.

## 4. Detener

```bash
COMPOSE_PROJECT_NAME=aura-demo docker compose stop
```

Usa `stop` y no `down -v`: el volumen guarda la base demo ya preparada.
