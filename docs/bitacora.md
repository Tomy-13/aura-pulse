# Bitácora de desarrollo

Registro de trabajo para retomar entre sesiones (Claude Code y Codex). Cada entrada indica la rama, lo hecho, lo verificado y lo pendiente. La más reciente va primero.

Flujo acordado con Tomy: commit y push directo a `main` cuando el trabajo está verificado. El trabajo en curso va en una rama (`feat/...`) que se sube con frecuencia como punto de control.

## 2026-12-08 · Fotos de cualquier lugar y claves (punto 2) · rama `feat/place-photos`

### Hecho

- **`PlacePhotos`** busca primero en Wikimedia Commons por las coordenadas del epicentro:
  - geosearch en 10 km;
  - imageinfo con licencia, autor, enlace a la licencia y distancia al epicentro;
  - descarta mapas, escudos y banderas;
  - solo JPEG o PNG de al menos 640 px servidos desde hosts de Wikimedia.

  Si Commons no tiene fotos, recurre a Pexels y luego a Unsplash por nombre, solo si hay claves. Si Commons falla y no hay respaldo, no guarda una lista vacía durante 12 h: reintenta tras el cooldown de 30 s.
- **Precarga:** `UsgsSyncService.call` encola `PrefetchPlacePhotosJob` para los sismos nuevos M 4,5+ de las últimas 24 h, una vez por sismo y espaciados 5 s. No precarga en demo ni en la importación histórica.
- La ficha y el mapa muestran la licencia (con enlace) y «a X km del epicentro».
- `.env.example`, README y CLAUDE.md actualizados.

### Verificado

- **Rails: 25/25.** Tests nuevos:
  - Commons por coordenadas (filtros, orden, licencia y User-Agent);
  - un fallo de Commons no se guarda como lista vacía;
  - la precarga encola solo los sismos nuevos M 4,5+;
  - en demo no se encola nada.
- **Commons en vivo:** Coquimbo, San Pedro de Atacama, Kermadec y Nagano devuelven 3 fotos con licencia cada uno.
- **Claves (punto 2), de punta a punta:**
  - `.env` está ignorado en la raíz, en `backend/` y en `frontend/`, y nunca entró al historial; tampoco el valor de ninguna clave.
  - Compose solo pasa las claves a los servicios de Rails (ancla `x-rails`), no al frontend.
  - El frontend no menciona las claves. Un build con claves canario no contiene ninguna.
  - `log/test.log` y los snapshots guardados no contienen los secretos de prueba.
- `npm test` 22/22, lint 0 errores, formato y build correctos.

### No verificado

- Pexels y Unsplash con claves reales: no hay claves en esta máquina. Solo se probaron con stubs.
- La precarga en el worker de Solid Queue en modo real: solo se probó con `ActiveJob::TestHelper`.

## 2026-12-08 · Mapa del sismo (punto 1) · rama `feat/quake-map`

### Estado

En `main` desde `a0a4e41`.

No se verificó en el navegador el modo real de punta a punta (teselas en vivo de Mapterhorn y EOX, GIBS del día, ShakeMap real). Solo se probó con curl y con stubs.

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

1. **Referencia visual intermitente: resuelta.** Era `mapa-sismo-coquimbo`. El mapa salía idéntico, pero el panel lateral cambiaba de desplazamiento según cuándo terminara de cargar el radar (`scrollIntoView` de la ficha). La referencia ahora solo captura `.quake-map`, y pasa 8 de 8 con `--repeat-each=4`.
2. **Punto 2 + fotos de cualquier lugar: hecho** en `feat/place-photos` (ver la entrada de arriba). Lo decidió Tomy el 2026-12-08: «Commons + precarga». Se descartó Google Imágenes: es de pago, necesita una clave nueva y devuelve imágenes sin licencia.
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
