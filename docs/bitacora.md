# Bitácora de desarrollo

Registro de trabajo para retomar entre sesiones (Claude Code y Codex). Cada entrada indica la rama, lo hecho, lo verificado y lo pendiente. La más reciente va primero.

Flujo acordado con Tomy: commit y push directo a `main` cuando el trabajo está verificado. El trabajo en curso va en una rama (`feat/...`) que se sube con frecuencia como punto de control.

## 2026-12-08 · Mapa del sismo (punto 1) · rama `feat/quake-map`

### Estado

Funciona en local. Aún no está en `main`.

### Hecho

- **Arreglos en `main`** de los daños que dejaron las fusiones de los PR #9–#12:
  - `5b2579f`: `LayersController` tenía una línea `each do` duplicada (error de sintaxis que tiraba todos los endpoints de capas).
  - `3660348`: CSS de `LayersPanel.vue` sin cerrar (Vite no compilaba) y tres tests de `domain.test.js` sin su `});`. En `main` no corría ningún test de dominio desde #9.
  - `68248ed`: referencia visual de 67P regenerada tras los cambios de órbitas de #8.
- **Mapa del sismo** (`c04ba37` en `feat/quake-map`), con MapLibre GL 6.21, cargado de forma diferida:
  - Botón «Ver mapa del sismo» en la ficha. Vuelo inclinado (62°) al epicentro, con zoom según la magnitud. Estado `map=1` en la URL.
  - **Capas activables, cada una con su atribución:**
    - Sentinel-2 cloudless 2024 de EOX (fondo por defecto, CC BY-NC-SA 4.0).
    - Relieve Mapterhorn (Terrarium) con sombreado.
    - Imagen NASA GIBS del día (desactivada por defecto).
    - Contornos ShakeMap con el color oficial de USGS.
    - Placas PB2002 (Bird 2003).
    - Fallas activas GEM.
  - Foto del lugar (Pexels o Unsplash) en el panel cuando existe.
  - **Backend:**
    - Tabla `active_faults`: migración `20261208000000`, importada por `aura:prepare` desde `backend/data/gem-active-faults.geojson.gz` (13.696 trazas).
    - `GET /api/v1/layers/faults?bbox=` (cruza el antimeridiano).
    - `GET /api/v1/layers/earthquakes/:id/shakemap`: solo hosts de USGS, 503 en demo.
  - **Demo sin red:** teselas reales en `frontend/public/maps/demo-tiles/` (13 MB):
    - Mapterhorn z0–6.
    - MODIS z0–7.
    - Sentinel-2 z0–9, más z10 junto al epicentro y una base mundial z0–3.

    La ficha y el mapa no piden la foto ni ShakeMap en demo (el detalle lleva `demo` desde `meta.demo`).

### Verificado

- Rails: 21/21.
- `npm test`: 22/22. Incluye que existan todas las teselas que pedirá cada uno de los 65 sismos demo.
- Lint: 0 errores. Formato y build: correctos.
- e2e del mapa en escritorio y móvil: pasa.
- Consola sin errores en demo.
- Datos comprobados contra su fuente:
  - Calama a 2253 m en Terrarium.
  - San Andrés a 30,5 mm/año en GEM.
  - Estructura real de `cont_mmi.json`.

### Pendiente

1. **Una referencia visual es intermitente** en la suite e2e completa: 2 de 3 ejecuciones fallaron con un 3–5 % de píxeles distintos. Por separado pasa. Hay que encontrarla con `npm run test:e2e:docker -- visual --repeat-each=3 --reporter=list` y hacerla determinista. Después, avanzar `main` hasta `feat/quake-map` (fast-forward).
2. **Punto 2:** claves `PEXELS_API_KEY` y `UNSPLASH_ACCESS_KEY` solo en el servidor (`.env` ignorado), verificadas de punta a punta. Sin claves, la ficha funciona sin foto.
3. **Punto 3:** auditoría de rendimiento (GPU, `dispose`), accesibilidad, e2e de los flujos nuevos y seguridad de los endpoints.
   - Hallazgo: `QuakeDetails#demo` deriva la intensidad y los reportes «lo sentí» de la magnitud. Choca con la regla de no inventar datos.
4. **Punto 4:** propuestas de valor para que Tomy elija:
   - alertas de tsunami;
   - comparación con sismos históricos;
   - línea de tiempo de una secuencia sísmica;
   - tránsito visible de la EEI;
   - clima espacial;
   - asteroides cercanos (NeoWs);
   - exoplanetas;
   - modo misión con telemetría.

### Para retomar

```bash
git fetch origin && git switch feat/quake-map
export COMPOSE_PROJECT_NAME=aura-demo AURA_DEMO=1 WEB_PORT=5185 API_PORT=3015
docker compose -f docker-compose.yml -f compose.dev.yml up -d --build
docker compose exec api bin/rails db:migrate aura:prepare   # crea e importa las fallas
cd frontend && npm ci && npm test && npm run lint && npm run format:check && npm run build
APP_URL=http://127.0.0.1:5185 npm run test:e2e:docker
```
