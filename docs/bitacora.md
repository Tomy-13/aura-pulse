# Bitácora de desarrollo

Registro de trabajo para retomar entre sesiones (Claude Code y Codex). Cada entrada indica la rama, lo hecho, lo verificado y lo pendiente. La más reciente va primero.

Flujo acordado con Tomy: commit y push directo a `main` cuando el trabajo está verificado. El trabajo en curso va en una rama (`feat/...`) que se sube con frecuencia como punto de control.

## 2026-12-08 · Pulido tras la prueba de Tomy (video) · rama `feat/quake-polish`

Tomy probó la app con datos reales y grabó un video. Los cuadros se extrajeron con Chromium (el ffmpeg de Playwright no decodifica VP8). Lo que mostraba:
- fotos de astronautas («ISS…») presentadas como fotos del lugar;
- fotos que no cargaban;
- un mapa del sismo que al alejarse era una losa plana con paredes grises;
- «Imagen NASA» sin valor;
- manchas grises sobre el océano del globo.

### Hecho

- **Fotos del lugar.** Medido sobre 25 sismos M 4,5+ reales: antes, 0 con foto real (9 de astronautas y 16 vacías); ahora, 22 con fotos del lugar y 3 con la vista satelital.
  - Se descartan las fotos desde el espacio (título, autor y categorías de la NASA), las observaciones de iNaturalist y GBIF, los mapas y los originales de menos de 800 px.
  - La localidad de referencia de USGS se busca en Wikidata: etiqueta más texto con el país, y entre homónimos se elige por la distancia declarada. Aporta su P18 y las fotos de Commons a ≤10 km de ella.
  - Cada foto lleva su distancia de gran círculo y «cerca de X».
  - El orden sigue las categorías: primero paisajes y calles; al final especies y comida.
- **Límites de Wikimedia (429).** Sin contacto, el límite es de 10 consultas por minuto; con contacto, 200. Tomy eligió la URL del repo como contacto: `AuraPulseBot/1.0 (https://github.com/Tomy-13/aura-pulse)`. Las consultas van en serie, con 0,35 s entre ellas.
- **`PlaceImage.vue`** reemplaza la foto de la ficha y del mapa. Si una foto no carga, pasa a la siguiente; si no hay ninguna, muestra la vista Sentinel-2 del epicentro (`satelliteCrop`, con su ancho en km).
- **Mapa del sismo:** proyección de globo con atmósfera. Parte de la Tierra entera (`departureCamera`) y desciende. Ya no hay bordes al alejarse.
- **«Imagen NASA» retirada** del globo y del mapa: frontend, `/layers/imagery`, tests, `gibs-demo.jpg` y `demo-tiles/gibs`.
- **Mancha gris del océano.** Era el Fresnel de Blinn-Phong de three (F90 = 1), que aun con especular 0 aclara los ángulos rasantes. Se parcheó `bsdfs` y se quitó el destello sintético: Blue Marble es un compuesto sin destello. También se borró `earth-water.png`.

### Verificado

- Rails 28/28 (tests nuevos de localidad, homónimos, filtros, gran círculo y User-Agent). Dominio 23/23 (recorte satelital y teselas demo). Lint, formato y build correctos.
- Capturas revisadas: Kokopo con foto real (danza Baining, «cerca de Kokopo · a 120,9 km») y Lata con vista satelital (192 km). El mapa se revisó a zoom 4, 2 y 1 sin bordes. Chile y la vista global, sin mancha. Medido en píxeles: el océano bajó de 87 a 9 donde estaba la mancha.

### Pendiente

- Punto 4: propuestas de valor para que Tomy elija.
- Decisión de Tomy: si el clima demo sintético se muestra como indisponible.

## 2026-12-08 · Desarrollo con datos reales · rama `feat/audit`

Tomy decidió trabajar sobre datos reales. El stack `aura-real` (web 5173, API 3016) se usa para desarrollar y revisar. `aura-demo` (5185, 3015) queda solo para los tests. Ver «Cómo correr» en CLAUDE.md.

Primera verificación en vivo, con el sismo `us6000ugyx`, M 4,5 a 11 km al SO de Camargo, Bolivia:
- La ficha trae datos de USGS: magnitud mb, 79 estaciones, estado revisado.
- La foto viene de Commons, de dominio público, a 1,7 km del epicentro.
- El mapa muestra teselas reales de EOX y Mapterhorn y 69 fallas de GEM. ShakeMap no existe para este sismo (503 esperado).

Dos fallos que solo se veían fuera de demo:
- La ficha mostraba «Cargando datos ampliados…» con los datos ya cargados: el aviso de demo había quedado en medio de la cadena `v-if`/`v-else`. Corregido.
- La atribución compacta de MapLibre se abría al cargar y tapaba el mapa en pantallas estrechas. Ahora se pliega al cargar (botón ⓘ). Se regeneró la referencia `mapa-sismo-coquimbo` y se revisó.

## 2026-12-08 · Auditoría (punto 3) · rama `feat/audit`

### Hecho

- **Datos inventados:** en demo, `QuakeDetails#demo` derivaba de la magnitud la intensidad, los reportes «lo sentí», el PAGER, las estaciones, el tsunami y una ciudad a 12 km. Ahora esos campos quedan `nil` (los sismos demo son sintéticos) y la ficha explica por qué faltan. Solo la secuencia, calculada sobre el archivo local, conserva valor.
- **Seguridad:**
  - `rate_limit` de 120 por minuto por IP en `weather`, `aircraft` y `flight`, porque aceptan coordenadas o hex libres y cada valor nuevo crea un snapshot y una consulta al proveedor. El proxy de Vite reenvía la IP (`xfwd`).
  - `/earthquakes/search` exige texto de hasta 100 caracteres y escapa `%` y `_` (`sanitize_sql_like`).
  - Revisado sin hallazgos:
    - SQL con parámetros enlazados o valores citados en `faults`, `EarthquakeQuery` y `sequence`;
    - `bbox` y números con rango;
    - cursor malformado responde 400;
    - CORS desactivado;
    - por defecto los puertos solo escuchan en 127.0.0.1;
    - el chat ya tenía su límite.
- **Rendimiento (GPU):** nuevo `memory.spec.js`. En 3 ciclos de Sistema Solar → Tierra → mapa, el heap pasó de 25,9 a 27,9 MB tras la recolección; se crearon 16 contextos WebGL y se perdieron 15 (solo queda el globo).
- **Accesibilidad:**
  - Al abrir el mapa, el foco entra en su región; al cerrarlo, vuelve al botón.
  - Los controles de MapLibre se anuncian en español (`MAP_LOCALE`, con un test que verifica sus claves).
  - Ningún control de la Tierra ni del Sistema Solar queda sin nombre accesible.

### No verificado

- El contraste de color del texto sobre fondos translúcidos: no hay una herramienta automática como axe instalada, y no la agregué sin consultarlo.
- La navegación con lector de pantalla real: solo se revisaron el árbol de accesibilidad y el foco.
- El modo demo del clima (`demo_weather`) también es sintético. Está marcado como demo, pero conviene decidir si se muestra como indisponible.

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
3. **Punto 3: hecho** en `feat/audit` (ver la entrada de arriba).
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
