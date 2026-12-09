# Aura Pulse

Observatorio en español: globo terrestre con sismos y capas en vivo, más un explorador del Sistema Solar. Es un proyecto personal: no hay Jira ni historias, y los PR no se ligan a tickets. Commits y PR en inglés. La interfaz, los comentarios y la documentación van en español.

## Arquitectura

- `backend/`: Rails 8 en modo API con PostgreSQL 15 y PostGIS. Solid Queue ejecuta la sincronización de USGS.
- `frontend/`: Vue 3 con Vite y globe.gl (three.js). No usa router ni store: el estado de la observación vive en la URL.
- `docker-compose.yml`: servicios `db`, `prepare` (`db:prepare aura:prepare`), `api`, `worker` y `frontend`, más `flowise` en el perfil `chat`. `compose.dev.yml` monta `backend/` para recargar código.
- `Dockerfile` (raíz) y `render.yaml`: imagen de producción para Render. Compila Vue en `public/` de Rails, ejecuta `db:prepare aura:prepare` al arrancar y corre Solid Queue dentro de Puma (`SOLID_QUEUE_IN_PUMA`). La base es Neon (PostGIS) vía `DATABASE_URL`. Producción usa caché en memoria y Action Cable `async`: el esquema no tiene tablas de Solid Cache ni Solid Cable.

### Capas terrestres

Una capa se compone de tres piezas:

1. Un método en `EarthLayers` (`backend/app/services/earth_layers.rb`) que valida la entrada con `LayerParams` y obtiene los datos con `ProviderSnapshot.fetch_data(key, ttl:)`.
2. Una acción en `Api::V1::LayersController`, generada para `weather iss aircraft flight faults` (cualquier error de entrada se convierte en una respuesta 400). La respuesta tiene status 503 cuando `meta.status == "unavailable"`.
   - Si la capa acepta coordenadas o códigos libres que crean snapshots nuevos, agrégala al `rate_limit` del controlador (hoy `weather aircraft flight`, 120 por minuto por IP).
3. Una ruta en `config/routes.rb` (`layers/<nombre>`) y el botón correspondiente en `layerNames` (`frontend/src/services/observation.js`) y en `LayersPanel.vue`.

Los sismos tienen su propio flujo: `UsgsSyncService` ingesta datos, `EarthquakeQuery` los filtra en PostGIS y pagina, y el controlador expone `earthquakes` y `event`. Los países se importan desde `backend/data/countries.geojson` con `Observatory.import_countries`, que descarta astillas de `ST_MakeValid` y fuerza sentido horario.

### Snapshots de proveedores

`ProviderSnapshot` persiste la última respuesta de cada proveedor por clave y serializa las solicitudes con `with_lock`.

- Con `ttl`, `cooldown` y `suspend_http` se controla la frecuencia de consulta y la suspensión ante errores HTTP.
- `envelope(source, mode, ttl)` genera el contrato `{data, meta: {source, mode, status, fetched_at, demo}}`, donde `status` es `fresh`, `stale` o `unavailable`.
- Las llamadas HTTP pasan por `ProviderHttp.read`, para que los tests puedan sustituirlo.
  - En los tests, el stub (`with_http`) se ejecuta con `self = ProviderHttp`. Usa variables locales o constantes: un método del test lanza `NoMethodError`, y si el servicio lo rescata, el fallo se esconde.

### Fotos del lugar

`PlacePhotos` recibe el sismo y busca fotos para cualquier punto del planeta.

- Primero busca en Wikimedia Commons por coordenadas: geosearch a menos de 10 km, ordenado por distancia, solo con licencia libre y hosts de Wikimedia.
- Si faltan fotos, busca la localidad de referencia de USGS en Wikidata (`reference`, `locality`). Entre homónimos elige el que está a la distancia declarada por USGS, y luego busca en Commons alrededor de ella. Cada foto lleva `distance_km` (gran círculo, radio IUGG) y `near`.
- Descarta fotos desde el espacio (`FROM_SPACE`, `SPACE_AUTHOR`, `SPACE_CATEGORY`), observaciones biológicas (`BIODIVERSITY`), mapas y originales de menos de `MIN_WIDTH`. Ordena por categorías: primero vistas del lugar.
- Todas las consultas a Wikimedia pasan por `wikimedia`: en serie, con `SPACING`, y con `USER_AGENT` con contacto (la URL del repositorio, elegida por Tomy). Sin contacto el límite es de 10 por minuto.
- Después recurre a Pexels y Unsplash por nombre, solo si hay claves.
- Sin fotos, `PlaceImage.vue` muestra la vista Sentinel-2 del epicentro (`satelliteCrop`). Una foto que no carga se descarta y pasa la siguiente.
- Si Commons falla y no hay respaldo, lanza una excepción en vez de guardar una lista vacía durante 12 h.
- `UsgsSyncService.call` precarga (`PrefetchPlacePhotosJob`) los sismos nuevos M 4,5+ de las últimas 24 h, una sola vez por sismo. La importación histórica no precarga.
- Las claves `PEXELS_API_KEY` y `UNSPLASH_ACCESS_KEY` existen solo en los servicios de Rails, leídas de `.env` (ignorado por Git).

### Modo demo

`AURA_DEMO=1` congela el reloj en `Observatory::DEMO_TIME` (7 de diciembre de 2026, 12:00 UTC). En este modo cada capa responde con datos locales: `backend/data/demo-*`, el bloque `if Observatory.demo?` de cada método y `frontend/public/maps/demo-tiles/`. `aura:prepare` impide mezclar en un volumen datos demo y reales, así que cada modo necesita su propio `COMPOSE_PROJECT_NAME`. Toda capa nueva debe funcionar en demo sin red.

### Frontend

- `App.vue` orquesta escenas, capas y paneles. `observation.js` lee y escribe la URL (`readObservation`/`encodeObservation`) y contiene la geometría pura (cámara del país, `globeCountries`, cajas de vista).
- `GlobeView.vue` encapsula globe.gl. Los añadidos a la escena son servicios con la forma `addX(globe) → { …, dispose }`:
  - `celestialSky.js`: cielo estrellado, con dos capas.
    - Estrellas del catálogo Yale (`public/maps/bright-stars.json`) como puntos a resolución nativa.
    - Resplandor galáctico de `star-sky.jpg`. Esta textura está en coordenadas galácticas: la longitud crece hacia la izquierda y el sur queda arriba.

    `setFrame(filas)` recibe la matriz ecuatorial→escena: `equatorialToGlobe(fecha)` en el globo y `equatorialToRender` en el Sistema Solar.
  - `earthquakeMarkers.js`: epicentros.
  - `earthSurface.js`: Sol real con `sun.js`, luces nocturnas y bloom. No lleva destello especular (Blue Marble no lo tiene). El parche de `bsdfs` quita el Fresnel F90 = 1 de three, que dibujaba una bola gris sobre el mar aun con especular 0.

  `SolarView.vue` y el resto de componentes pesados se cargan con `defineAsyncComponent`.
- Sistema Solar con dos escalas (`scale` en la URL):
  - `real`: UA y radios físicos (`realPosition`, `bodyRadius`).
  - `didactic`: `visual()`, con distancias logarítmicas y radios aumentados.

  `place(id, fecha, escala)` despacha entre ambas.
  - Las geometrías son unitarias y se escalan con `bodyRadius`.
  - El renderer usa `logarithmicDepthBuffer`. Un `ShaderMaterial` con test de profundidad debe incluir los chunks `logdepthbuf_*` (ver `cometTail.js`).
  - Los cuerpos de menos de unos píxeles se dibujan con `bodyBeacons.js`.
  - Los cuerpos nuevos (p. ej. exoplanetas) deben dar su radio en km y su posición en UA.
- Mapa del sismo (`QuakeMap.vue`, MapLibre GL cargado de forma diferida): estilo puro en `services/quakeMap.js` (`quakeMapStyle`, `arrivalCamera`, `regionBox`, `TOGGLES`).
  - Proyección de globo con atmósfera (`projection: globe`, `sky`): parte de `departureCamera` y desciende con `arrivalCamera`. Nunca se ven bordes de mapa plano.
  - Fuentes: Sentinel-2 cloudless de EOX, terreno Mapterhorn, placas PB2002 (`public/maps/tectonic-plates-pb2002.json`), fallas GEM (`/layers/faults`, tabla `active_faults` importada por `aura:prepare`) y ShakeMap (`/layers/earthquakes/:id/shakemap`).
  - En demostración usa teselas reales de `public/maps/demo-tiles/` con `bounds`. Vite responde `index.html` a las teselas ausentes y MapLibre no puede decodificarlo, así que una tesela nueva fuera del paquete rompe la demo. `domain.test.js` comprueba que existe cada tesela que se pedirá para los 65 sismos demo.
  - `maplibre-gl` está en `optimizeDeps.exclude`: su worker se carga con `new URL(..., import.meta.url)`.
  - El detalle del sismo lleva `demo` (de `meta.demo`). La ficha y el mapa no piden la foto ni ShakeMap en demo.
- Un solo fondo: el lienzo de cada escena (`.scene` en `GlobeView`, `.solar-canvas` en `SolarView`) se extiende con `bleedCanvas` (`services/bleed.js`) a toda la vista, con `z-index: -1`, detrás de la cabecera y del panel.
  - La cámara se centra en el escenario visible: en el globo con `globeOffset` y en el Sistema Solar con `setViewOffset`. Además, `bleedFov` conserva el encuadre.
  - Las cajas del layout tienen `pointer-events: none` para que los punteros lleguen al lienzo.
  - En los tests, el centro del globo es el centro de `.stage`, no el del lienzo.
- Color en WebGL: el globo renderiza con `UnrealBloomPass` y `OutputPass`, de modo que la escena se compone en espacio lineal.
  - Los `ShaderMaterial` propios deben escribir color lineal y terminar con `#include <colorspace_fragment>`; `linearOutput()` de `earthSurface.js` lo aplica. Si no, se ven lavados.
  - Las transparencias también se mezclan en lineal, así que sobre zonas oscuras usa opacidades muy bajas.
- `api.js` expone `api(path, params, signal)` y `latestRequest()`, que descarta respuestas tardías.
- La lógica pura va en `src/services/*.js` y se prueba en `test/domain.test.js`.

## Convenciones

- No agregues variables de entorno salvo que sea imprescindible.
- Sigue el patrón existente antes de introducir abstracciones nuevas.
- Atribuye a cada fuente de datos en README y en `meta.source`.
- Prettier con su configuración por defecto (`frontend/.prettierrc.json`) y ESLint con el preset `flat/recommended` de `eslint-plugin-vue` más `eslint-config-prettier`. CI falla con errores de lint o de formato. Los avisos de ESLint no lo hacen fallar.
- `frontend/.prettierignore` lista archivos anteriores a Prettier. Si tocas uno, formatéalo y quítalo de la lista.
- El backend no tiene linter configurado. Imita el estilo compacto del archivo que edites.

## Cómo correr

Se desarrolla y se revisa con **datos reales** (decisión de Tomy del 2026-12-08). El modo demo queda solo para los tests y las capturas de referencia. Los dos stacks conviven, con proyectos y volúmenes separados.

Stack real: web 5173 y API 3016.

```bash
COMPOSE_PROJECT_NAME=aura-real AURA_DEMO=0 API_PORT=3016 \
  docker compose -f docker-compose.yml -f compose.dev.yml up -d db api worker
cd frontend && API_TARGET=http://127.0.0.1:3016 npm run dev -- --port 5173 --strictPort
```

La primera sincronización de USGS tarda uno o dos minutos. Al validar un cambio visual, revísalo también con un sismo real. Algunos fallos solo aparecen fuera de demo, porque en demo no hay foto ni ShakeMap y la ficha muestra otra rama.

El stack de tests en modo demo usa los puertos que esperan los tests: web 5185 y API 3015.

```bash
export COMPOSE_PROJECT_NAME=aura-demo AURA_DEMO=1 WEB_PORT=5185 API_PORT=3015
docker compose up -d --build
curl -fsS http://127.0.0.1:5185/api/v1/context   # {"demo":true,...}
```

Para trabajar en Vue en el host con Node 22, con el API del stack demo:

```bash
cd frontend && API_TARGET=http://127.0.0.1:3015 npm run dev -- --port 5185 --strictPort
```

Tras cambiar la importación de países, vuelve a importarlos con `docker compose exec api bin/rails aura:prepare`.

## Tests

Todos se ejecutan desde la raíz con el stack demo levantado.

```bash
# Backend (Rails + PostGIS, base de pruebas aparte)
docker compose exec -T -e RAILS_ENV=test -e AURA_DEMO=0 -e PARALLEL_WORKERS=1 \
  -e DATABASE_URL=postgresql://postgres:password@db:5432/aura_pulse_test api bin/rails db:prepare test

cd frontend
npm test                 # dominio (node:test)
npm run lint             # ESLint
npm run format:check     # Prettier
npm run build
APP_URL=http://127.0.0.1:5185 npm run test:e2e:docker   # e2e y capturas en Docker
```

- Los e2e (`test/browser/`) corren en escritorio y móvil.
- `memory.spec.js` alterna escenas y abre el mapa varias veces, fuerza la recolección por CDP y comprueba que el heap no crece y que solo queda vivo el contexto WebGL visible. Un renderizador nuevo debe liberarse en `onBeforeUnmount` (`dispose`, `forceContextLoss` o `map.remove()`).
- Con render por software, el mapa del sismo tarda ~35 s en quedar en reposo (`data-ready`). Usa timeouts amplios.
- Un navegador oculto o una pestaña en segundo plano no ejecutan `requestAnimationFrame`. MapLibre no llega a `load` y parece colgado, sin errores. Para verificar el mapa, usa Playwright, que renderiza sin ventana visible.
- `visual.spec.js` compara capturas de referencia del modo demo en `test/browser/visual.spec.js-snapshots/`. Esas referencias se generan y comparan solo dentro de la imagen oficial de Playwright (`npm run test:e2e:docker`), con la misma versión que `@playwright/test`, porque el render WebGL y las fuentes cambian entre máquinas. `npm run test:e2e` en el host sirve para los demás tests.
- Si un cambio visual es intencional, regenera las referencias con `npm run test:e2e:docker -- visual --update-snapshots` y revisa las imágenes antes de hacer commit.
- La skill `.claude/skills/aura-demo` describe cómo levantar el stack y sacar capturas.
