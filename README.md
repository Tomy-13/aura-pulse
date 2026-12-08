# Aura Pulse

Observatorio local en español. Selecciona Chile en el globo o en el buscador para detener el giro, acercarte al país y filtrar el radar. Elige una barra de la línea temporal para explorar sus eventos. Un clic sobre un epicentro o su fila abre la misma ficha. Un clic en el océano quita la selección y vuelve a la vista global. La dirección del navegador conserva país, punto de observación, cámara, evento, capas y fechas. Desde **Sistema Solar** puedes explorar el Sol, los ocho planetas y la Luna, enfocar un cuerpo y avanzar el reloj.

## Arranque local

Necesitas Docker Engine y Docker Compose v2. La imagen de frontend instala las dependencias del archivo de bloqueo con Node 22 y `npm ci`. Ejecuta desde la raíz del repositorio.

```bash
docker compose up -d --build
docker compose ps -a
curl -fsS http://127.0.0.1:5173/api/v1/context
```

Abre [Aura Pulse local](http://127.0.0.1:5173/). Compose inicia PostgreSQL 15 con PostGIS, ejecuta la preparación de Rails, espera a que la API responda y publica Vite. El contenedor `prepare` debe terminar con código 0. El worker de Solid Queue comparte PostgreSQL con la API. En modo real, el radar se llena tras la primera ingesta de USGS.

| Variable | Predeterminado | Uso |
|---|---|---|
| `WEB_HOST`, `WEB_PORT` | `127.0.0.1`, `5173` | Dirección y puerto publicados por Docker. |
| `API_PORT` | `3001` | Puerto de Rails en el loopback IPv4 del host. |
| `AURA_DEMO` | `0` | Con `1`, activa datos locales y el instante de referencia del 7 de diciembre de 2026 a las 12:00 UTC. Usa un volumen independiente para cada modo. |
| `API_TARGET` | `http://127.0.0.1:3001` con Vite en el host | Compose configura `http://api:3000`. El navegador consulta `/api/v1` en el origen de la página. |
| `FLOWISE_URL`, `FLOWISE_CHATFLOW_ID`, `FLOWISE_API_KEY` | Vacías | Configuración opcional del chatbot en el servidor. |
| `PEXELS_API_KEY`, `UNSPLASH_ACCESS_KEY` | Vacías | Claves opcionales y gratuitas. Respaldo por nombre del lugar (Pexels y luego Unsplash) cuando Wikimedia Commons no tiene fotos a menos de 10 km del epicentro. Copia `.env.example` a `.env`, que Git ignora. Rails las lee solo en el servidor: no llegan al navegador, a los logs ni a las respuestas. Sin ellas, las fotos siguen saliendo de Commons. |

Si otra aplicación usa el puerto IPv4 5173, usa `WEB_HOST=::1 docker compose up -d --build` y abre [el observatorio por IPv6](http://[::1]:5173/). Para desarrollo de Rails con recarga de código, añade `-f docker-compose.yml -f compose.dev.yml` a Compose. Tanto la imagen como el montaje usan `/rails`. Para desarrollar Vue en el host, arranca `docker compose up --build -d api worker` y ejecuta `npm ci && npm run dev -- --port 5173 --strictPort` desde `frontend` con Node 22.12 o posterior de la serie 22. Para servir `frontend/dist`, configura el servidor web para entregar `index.html` y reenviar `/api/` a Rails conservando el prefijo. Las credenciales de PostgreSQL incluidas son para el entorno local.

## Migrar una instalación existente

La migración añade columnas de procedencia a `earthquakes`, un punto de epicentro con SRID 4326, un disparador para las escrituras futuras, polígonos de países y caché de proveedores. Rellena las coordenadas anteriores en lotes de 500 y añade índices GiST. Los arrays de coordenadas anteriores conservan el orden longitud, latitud y profundidad. Rails usa `backend/db/structure.sql` para reconstruir funciones, geometrías, índices y tablas de Solid Queue.

Haz primero una restauración lógica en un proyecto nuevo. Los comandos siguientes corresponden a la base de desarrollo del Compose anterior. Ejecuta el primer comando mientras el contenedor original esté activo. Para un cambio definitivo, detén primero sus escritores y crea un respaldo final para que incluya los últimos registros.

```bash
umask 077
docker exec aura_pulse_db pg_dump -U postgres -Fc aura_pulse_development > aura-anterior.dump
docker exec -i aura_pulse_db pg_restore --list < aura-anterior.dump > /dev/null
export COMPOSE_PROJECT_NAME=aura-migracion
export API_PORT=3014 WEB_PORT=5184
docker compose up -d --wait db
docker compose exec -T db createdb -U postgres aura_pulse_development
docker compose exec -T db pg_restore --exit-on-error --no-owner -U postgres -d aura_pulse_development < aura-anterior.dump
docker compose up -d --build
docker compose logs prepare
docker compose exec -T db psql -U postgres -d aura_pulse_development -c 'SELECT postgis_lib_version(), count(*), count(epicenter) FROM earthquakes;'
docker compose exec -T db psql -U postgres -d aura_pulse_development -c "SELECT indexname FROM pg_indexes WHERE tablename IN ('countries','earthquakes') ORDER BY 1;"
curl -fsS "http://127.0.0.1:5184/api/v1/layers/earthquakes?country=CHL"
```

`createdb` se ejecuta sobre el volumen nuevo y vacío. Comprueba que el total coincide con tu respaldo antes de activar la ingesta, que las coordenadas válidas tienen epicentro y que existen los índices `earthquakes_epicenter` y `countries_boundary`. Ajusta los puertos del proyecto migrado cuando hayas comprobado las consultas. Para volver a la versión anterior, detén el proyecto nuevo con `docker compose stop`, regresa al checkout anterior y arranca sus contenedores con el proyecto y volumen originales. Conserva ambos volúmenes y el archivo de respaldo hasta verificar la recuperación.

## Flujos y contratos

Solid Queue consulta USGS cada tres minutos. La primera sincronización descarga el feed mensual de todas las magnitudes y conserva los eventos de tipo earthquake. Durante las siguientes 24 horas usa el feed horario. Una interrupción superior a 50 minutos fuerza una nueva carga mensual. El archivo histórico FDSN manual importa M4.5+. Rails valida los eventos y conserva la revisión más reciente por `external_id`. PostGIS filtra los registros completos antes de calcular recuentos y paginar. La pertenencia territorial usa `ST_Covers` sobre la geometría simplificada de Natural Earth. Los sismos mar adentro pueden verse con un rectángulo geográfico. Para importar hasta 31 días seguidos del catálogo FDSN, se pagina por día y se guarda el último día completado. Repetir el comando permite reanudarlo.

```bash
docker compose exec -T -e FROM=2024-01-01 -e TO=2024-01-07 api bin/rails aura:history
```

Las capas responden con `data` y `meta`. `source`, `mode`, `status` y `fetched_at` identifican procedencia, naturaleza, frescura y última descarga. `fresh` identifica datos vigentes, `stale` la última respuesta conservada y `unavailable` la falta de datos utilizables. Una consulta válida con cero eventos tiene `meta.total = 0`. La API usa ISO 8601 UTC. La interfaz presenta hora local para observaciones y UTC en el reloj solar.

| Ruta bajo `/api/v1` | Parámetros y respuesta |
|---|---|
| `GET /context` | `demo` y reloj `now`. |
| `GET /countries` | Features GeoJSON con `id` de Natural Earth, nombre en español y multipolígono. Chile es `CHL`. |
| `GET /layers/earthquakes` | `from` inclusivo y `to` exclusivo, máximo 366 días, `min_mag`, `country`, `bbox=oeste,sur,este,norte`, `view=epicenters\|clusters\|points`, `limit=1..500`, `cursor`. Devuelve eventos, agrupaciones cuando se solicitan y hasta 24 barras sobre todas las coincidencias. `meta` incluye total, cantidad en la página, siguiente cursor y fechas extremas del archivo local. Las fechas extremas pueden abarcar huecos. Con `view=epicenters` y `min_mag=all` se incluyen todos los epicentros del intervalo de hasta 31 días, incluso con magnitud desconocida. La lista sigue paginada por separado. |
| `GET /layers/earthquakes/:external_id` | Identificador USGS, magnitud, lugar, coordenadas, profundidad en km, instante de ocurrencia y enlace si lo publica el proveedor. |
| `GET /layers/earthquakes/:external_id/details` | Ficha ampliada: intensidad máxima ShakeMap (Mercalli modificada), reportes «Did You Feel It?», alerta PAGER, aviso de tsunami, ciudades cercanas con población, resumen tectónico y la secuencia en 150 km (réplicas de 7 días y sismos previos de 30 días) calculada con PostGIS sobre el archivo local. En demostración los sismos son sintéticos: no se deriva ningún valor de la magnitud y solo se calcula la secuencia; el resto queda indisponible. |
| `GET /layers/earthquakes/:external_id/photo` | Hasta tres fotografías del lugar, para un sismo en cualquier punto del planeta, cada una con autor, licencia y distancia de gran círculo al epicentro. 1) Wikimedia Commons a menos de 10 km del epicentro. 2) Si faltan (sismos en el mar o en zonas remotas), la localidad de referencia de USGS («120 km SSW of Kokopo»): Wikidata da sus coordenadas e imagen curada (P18), y entre homónimos se elige el que está a la distancia que declara USGS; luego Commons a menos de 10 km de ella, y la foto indica «cerca de Kokopo». 3) Pexels y luego Unsplash por nombre, si hay claves. Se descartan las fotos tomadas desde el espacio (tripulaciones de la EEI, imágenes de la NASA), las observaciones biológicas (iNaturalist, GBIF), los mapas y los originales de menos de 800 px; las vistas del lugar (paisajes, calles, costas, edificios) van primero. Sin ninguna foto, la ficha muestra la vista satelital Sentinel-2 del epicentro con su escala. Las consultas a Wikimedia van en serie, con al menos 0,35 s entre ellas, y se identifican con contacto (`AuraPulseBot/1.0 (https://github.com/Tomy-13/aura-pulse)`): sin contacto el límite es de 10 consultas por minuto. Si Commons falla y no hay respaldo, no se guarda una lista vacía: se reintenta a los 30 s. Si Commons falla y no hay respaldo, no se guarda una lista vacía: se reintenta a los 30 s. Al sincronizar USGS se precargan las fotos de los sismos nuevos M 4,5+ de las últimas 24 horas (`PrefetchPlacePhotosJob`). Responde 503 si no hay fotos y en demostración. |
| `GET /layers/earthquakes/:external_id/shakemap` | Contornos de intensidad (MMI) del producto ShakeMap de USGS (`download/cont_mmi.json`), con el valor y el color oficial de cada isolínea. Solo sigue enlaces de `earthquake.usgs.gov`. Responde 503 si el sismo no tiene ShakeMap y en demostración, porque los sismos demo son sintéticos. |
| `GET /layers/faults` | `bbox` obligatorio, también a través de 180°. Fallas activas de GEM importadas en PostGIS: nombre, tipo de deslizamiento y tasa más probable en mm/año. Hasta 3.000 trazas por consulta (`meta.truncated`). Funciona sin red. |
| `GET /layers/weather` | `lat` y `lng`. Hasta 24 horas de temperatura (°C), precipitación (mm) y viento (km/h), con coordenadas del pronóstico. |
| `GET /layers/iss` | Objeto OMM del catálogo 25544, época del modelo y hora de descarga. Vue usa SGP4 para estimar posición, trayectoria y el siguiente paso por encima de 10° durante las próximas 48 horas. |
| `GET /layers/aircraft` | `bbox` y `at` opcionales. Aeronaves ficticias `SIM-…`, coordenadas, rumbo en grados, altitud en metros y hora de simulación. La misma fecha y región producen el mismo resultado. |
| `GET /earthquakes` y `GET /earthquakes/search` | Contratos anteriores en forma de array. El primero devuelve hasta 200 eventos. La búsqueda acepta `country` como texto del lugar (hasta 100 caracteres; `%` y `_` se buscan literalmente) y `mag` para devolver hasta cinco coincidencias. |
| `GET /chat` y `POST /chat` | Estado `enabled` y predicción con cuerpo JSON `{"message":"…"}`. Hasta 2.000 caracteres y diez solicitudes por minuto por cliente. |

```bash
curl -fsS 'http://127.0.0.1:5173/api/v1/layers/earthquakes?country=CHL&min_mag=4.5&limit=5'
curl -fsS 'http://127.0.0.1:5173/api/v1/layers/earthquakes?bbox=175,-25,-175,-10&view=clusters'
curl -fsS 'http://127.0.0.1:5173/api/v1/layers/weather?lat=-33.45&lng=-70.66'
curl -fsS 'http://127.0.0.1:5173/api/v1/layers/aircraft?bbox=-75,-38,-68,-30&at=2026-12-07T12:00:00Z'
```

Los adaptadores climatológico, orbital y de imágenes comparten snapshots persistentes y serializan las solicitudes por clave. El clima se almacena durante 30 minutos por coordenadas redondeadas a centésimas de grado. El catálogo de imágenes se conserva 12 horas. La EEI admite una consulta cada dos horas. Un error HTTP de CelesTrak suspende las descargas automáticas incluso después de reiniciar Rails. Tras comprobar la respuesta y corregir su causa, un operador puede reactivar el elemento con `docker compose exec api bin/rails runner 'ProviderSnapshot.find_by!(key: "iss:25544").update!(suspended: false)'`. La espera mínima sigue vigente. Los fallos de teselas dejan visible la textura base.

Clima, aeronaves y ficha de vuelo aceptan coordenadas o códigos libres, y cada valor nuevo consulta al proveedor. Por eso admiten 120 solicitudes por minuto por cliente; al superarlas responden 429. El proxy de Vite reenvía la IP del cliente (`X-Forwarded-For`). Si sirves `frontend/dist` con otro servidor, haz que también la reenvíe, o el límite se aplicará a todos los usuarios juntos.

El chat se habilita al configurar las tres variables de Flowise en Rails. Para usar el servicio opcional, inicia `docker compose --profile chat up -d`, configura tu flujo en Flowise y usa `http://flowise:3000` como URL interna. El repositorio requiere un flujo configurado por el operador. **Revoca la clave publicada en la versión anterior**, crea otra en Flowise, configúrala en `FLOWISE_API_KEY` y recrea la API. Usa una clave diferente para cada entorno. La prueba de Rails sustituye el proveedor y verifica el destino y el contenido de la predicción. [Documentación de Flowise](https://docs.flowiseai.com/api-reference/prediction)

## Pruebas reproducibles

Desde la raíz, usa un proyecto y un volumen independientes. En demostración, la API, los elementos orbitales, las aeronaves y la captura satelital funcionan con datos locales. La interfaz identifica el modo de demostración.

```bash
export COMPOSE_PROJECT_NAME=aura-demo AURA_DEMO=1 WEB_PORT=5185 API_PORT=3015
docker compose up -d --build
curl -fsS http://127.0.0.1:5185/api/v1/context
docker compose exec -T -e RAILS_ENV=test -e AURA_DEMO=0 -e PARALLEL_WORKERS=1 -e DATABASE_URL=postgresql://postgres:password@db:5432/aura_pulse_test api bin/rails db:prepare test
cd frontend
npm ci
npm run lint
npm run format:check
npm test
npm run build
APP_URL=http://127.0.0.1:5185 npm run test:e2e:docker
```

Las pruebas de navegador se ejecutan en la imagen Docker oficial de Playwright, con la misma versión que `@playwright/test`. Así las capturas de referencia de `frontend/test/browser/visual.spec.js-snapshots/` se comparan con el mismo render en local y en CI. Si un cambio visual es intencional, regenera las referencias con `npm run test:e2e:docker -- visual --update-snapshots` y revisa las imágenes antes de confirmar el cambio.

La prueba astronómica compara Tierra, Marte y Luna con vectores geométricos de Horizons, centros 399, 499 y 301, respectivamente, origen en el Sol (`500@10`), plano del marco ICRF, unidades UA y fecha juliana 2451545.0 TDB. Usa una tolerancia de 0,0001 UA y datos fijados en `frontend/test/fixtures/jpl-j2000.json`. Astronomy Engine calcula posiciones en el sistema ecuatorial J2000. El render convierte a eclíptica. Por defecto usa la **escala real**: posiciones heliocéntricas y radios físicos en unidades astronómicas, con el Sol 109 veces más ancho que la Tierra y la Luna a su distancia real. El zoom es multiplicativo, desde un núcleo de cometa de pocos kilómetros hasta 400 UA, con búfer de profundidad logarítmico. Un cuerpo que mide menos de unos píxeles se muestra como un punto de su color con su nombre, y se puede elegir con un clic. La **escala didáctica** comprime las distancias en escala logarítmica, magnifica los radios y dibuja la Luna respecto a la Tierra. La escala elegida se guarda en la dirección (`scale=real|didactic`). Las fichas conservan siempre las distancias físicas. [JPL Horizons](https://ssd.jpl.nasa.gov/horizons/) · [Astronomy Engine](https://github.com/cosinekitty/astronomy)

### Representación y procedencia

Desde la ficha de un sismo, **Ver mapa del sismo** abre un mapa 3D de la zona con MapLibre GL, sin dejar el globo. El mapa usa la proyección de globo con atmósfera: parte de la Tierra entera vista desde el espacio y desciende inclinado sobre el epicentro, más cerca cuanto menor es la magnitud. Al alejarse se ve el planeta, nunca un mapa plano con bordes. Cada capa se activa y desactiva desde el panel, y su atribución aparece en el botón (i) del mapa:

- Satélite sin nubes: mosaico anual Sentinel-2 cloudless 2024 de EOX (10 m por píxel). Es el fondo por defecto.
- Relieve 3D: terreno Terrarium de Mapterhorn con sombreado.
- Intensidad: contornos MMI de ShakeMap con su color oficial y una leyenda.
- Placas tectónicas: modelo PB2002 de Bird (2003).
- Fallas activas: GEM Global Active Faults Database.

La imagen del lugar (foto o vista satelital) también aparece en el panel. **Vista cenital** y **Vista 3D** cambian la inclinación, y **Volver al globo** o Escape cierran el mapa. La dirección conserva el mapa abierto (`map=1`).

En demostración el mapa funciona sin red con teselas reales empaquetadas en `frontend/public/maps/demo-tiles/`:

- Mapterhorn: zoom 0–6.
- Sentinel-2: zoom 0–9, más zoom 10 junto al epicentro, y una base mundial de zoom 0–3.

Cubren ±2° alrededor de los cinco puntos de los sismos demo. Mapterhorn no publica la tesela 6/18/37 (océano), así que se sirve a nivel del mar, como sus vecinas. ShakeMap y la foto no existen para los sismos demo, que son sintéticos: el mapa lo indica como «indisponible en demostración» y la ficha muestra la vista satelital, también empaquetada.

El mapa mensual pinta una marca por epicentro con un solo búfer WebGL. Al tocar la marca se abre su ficha USGS. Los filtros antiguos de una URL se respetan. **Ver todos los sismos · 30 días** recupera la vista global y todas las magnitudes. La disponibilidad depende de los eventos publicados por USGS. El modo de demostración usa un conjunto local reducido.

El globo se ilumina con el Sol en su posición real, calculada con Astronomy Engine. El terminador separa el día de la noche, las luces de ciudades aparecen solo en el lado nocturno y los océanos reflejan el Sol. En modo demostración la iluminación corresponde al 7 de diciembre de 2026 a las 12:00 UTC. En modo real sigue la hora actual. Los países muestran solo su borde. El país bajo el puntero o seleccionado eleva su tapa. El cielo muestra las 9.096 estrellas del Yale Bright Star Catalog (hasta magnitud 6,5) como puntos nítidos a la resolución de la pantalla, con brillo según su magnitud y color según su temperatura (índice B−V). Detrás, el resplandor de la Vía Láctea se proyecta en coordenadas galácticas, alineado con esas estrellas. En la Tierra, el cielo gira con el tiempo sidéreo, coherente con la posición del Sol. En el Sistema Solar, usa el mismo marco eclíptico que los planetas. Las estrellas se proyectan respecto a la orientación de la cámara. Las aeronaves muestran una silueta orientada, coloreada según su altitud, con su indicativo y la estela de posiciones recibidas (hasta 45 minutos). Al seleccionar un vuelo, una ficha muestra modelo, matrícula, aerolínea, ruta, velocidad, rumbo, régimen vertical y código squawk, con alerta si declara emergencia. El asistente se abre desde ambas escenas. Si Flowise está desconectado, el resumen local describe los datos que ya están en pantalla.

Los mapas de 2.048 píxeles, la Vía Láctea y la textura radial de los anillos son adaptaciones de **Solar System Scope / INOVE**, bajo **CC BY 4.0**. Las imágenes se han recomprimido y proyectado sobre las mallas. Algunas áreas de las texturas se reconstruyen de forma ilustrativa. [Mapas originales](https://www.solarsystemscope.com/textures/) · [Licencia](https://creativecommons.org/licenses/by/4.0/)

Para 4 Vesta, 433 Eros, 1P/Halley y 67P/Churyumov-Gerasimenko, los diámetros provienen de SBDB. La órbita de dos cuerpos usa elementos heliocéntricos de Horizons en la eclíptica J2000, JDTDB 2461381.5 (7 diciembre 2026). Los comandos de Horizons fueron `4;`, `433;`, `DES=1P; CAP;` y `90000703`, con centro `500@10` y unidades `AU-D`. Las pruebas comparan la posición en la época con vectores independientes del mismo servicio. La aproximación pierde precisión al alejarse de la época. Las formas de los núcleos y asteroides son ilustrativas: siluetas inspiradas en las publicadas (Vesta achatado con la cuenca del polo sur, Eros alargado, Halley en forma de cacahuete y 67P con dos lóbulos), con relieve y cráteres procedimentales, color de regolito y rotación propia según el reloj. En los cometas, **Ver perihelio del modelo** mueve el reloj al punto de mayor acercamiento calculado. A menos de 3 UA aparece una coma con dos colas ilustrativas: la de iones, recta, azul y opuesta al Sol, y la de polvo, más ancha y curvada hacia atrás en la órbita. Su longitud crece al acercarse al Sol. [JPL SBDB](https://ssd-api.jpl.nasa.gov/doc/sbdb.html) · [JPL Horizons](https://ssd.jpl.nasa.gov/horizons/)

## Fuentes y atribución

- Sismos del USGS. El catálogo histórico y el feed periódico se importan con el identificador de evento del proveedor. [USGS GeoJSON](https://earthquake.usgs.gov/earthquakes/feed/v1.0/geojson.php) · [Catálogo FDSN](https://earthquake.usgs.gov/fdsnws/event/1/)
- Estrellas del Yale Bright Star Catalog, 5.ª edición revisada (Hoffleit y Warren, 1991), posiciones J2000, dominio público. La conversión compacta está en `frontend/public/maps/bright-stars.json`. [Catálogo en el CfA de Harvard](http://tdc-www.harvard.edu/catalogs/bsc5.html)
- Mapa del sismo:
  - Terreno de [Mapterhorn](https://mapterhorn.com/attribution) (codificación Terrarium; fuentes y licencias por región en su página de atribución).
  - Mosaico [Sentinel-2 cloudless 2024 de EOX IT Services GmbH](https://cloudless.eox.at) (Contains modified Copernicus Sentinel data 2024), bajo [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). Uso no comercial.
  - Límites de placas PB2002 de Bird (2003), *An updated digital model of plate boundaries*, G³ 4(3), 1027, [doi:10.1029/2001GC000252](https://doi.org/10.1029/2001GC000252), en la conversión GeoJSON de Hugo Ahlenius (Nordpil), [fraxen/tectonicplates](https://github.com/fraxen/tectonicplates), bajo Open Data Commons Attribution 1.0.
  - [GEM Global Active Faults Database](https://github.com/GEMScienceTools/gem-global-active-faults), Styron y Pagani (2020), *Earthquake Spectra* 36(1_suppl), 160–180, [doi:10.1177/8755293020944182](https://doi.org/10.1177/8755293020944182), bajo CC BY-SA 4.0. Versionada comprimida en `backend/data/gem-active-faults.geojson.gz` e importada con `aura:prepare`.
  - Contornos de intensidad de [USGS ShakeMap](https://earthquake.usgs.gov/data/shakemap/).
- Polígonos de Natural Earth 1:110m, admin 0 countries, versión 5.1.2, dominio público. La fuente versionada está en `backend/data/countries.geojson`. [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/)
- Pronóstico de Open-Meteo. El acceso gratuito de esta integración corresponde a uso no comercial y está sujeto a los límites publicados por el proveedor. [Condiciones y atribución](https://open-meteo.com/en/terms)
- El globo usa la textura terrestre Blue Marble y las luces nocturnas (NASA Earth at Night) del ejemplo de ThreeGlobe. Blue Marble es un compuesto sin destello solar, así que el océano no lleva reflejo sintético. Los mapas solares y sus créditos se detallan arriba. [Recurso de ThreeGlobe](https://github.com/vasturiano/three-globe/tree/master/example/img)
- Intensidad (ShakeMap), «Did You Feel It?», PAGER, tsunami, ciudades cercanas (GeoNames) y resumen tectónico del [USGS Earthquake Hazards Program](https://earthquake.usgs.gov/data/comcat/). Las réplicas y los sismos previos se calculan con el archivo local del propio USGS.
- Fotografías de lugares de [Wikimedia Commons](https://commons.wikimedia.org), cada una con su licencia libre (CC BY, CC BY-SA, CC0 u otra), su autor y el enlace a su página. Coordenadas e imagen curada de las localidades de [Wikidata](https://www.wikidata.org) (CC0). Las consultas se identifican con un User-Agent con contacto, como exige la [política de Wikimedia](https://foundation.wikimedia.org/wiki/Policy:Wikimedia_Foundation_User-Agent_Policy), y respetan sus [límites](https://www.mediawiki.org/wiki/Wikimedia_APIs/Rate_limits). Como respaldo se usan [Pexels](https://www.pexels.com) y [Unsplash](https://unsplash.com/?utm_source=aura_pulse&utm_medium=referral), y cada foto muestra a su autor y enlaza a su página, como exigen ambos proveedores. Solo se guarda en caché el enlace (12 horas), nunca la imagen.
- Elementos GP de CelesTrak y propagación local con satellite.js. El paso previsto expresa elevación geométrica sobre el horizonte. [Política de CelesTrak](https://celestrak.org/usage-policy.php) · [satellite.js](https://github.com/shashwatak/satellite-js)
- Elementos GP de CelesTrak y propagación local con satellite.js (posición, velocidad, periodo, perigeo y apogeo, iluminación solar con sombra cilíndrica de la Tierra y círculo de visibilidad). El paso previsto expresa elevación geométrica sobre el horizonte. [Política de CelesTrak](https://celestrak.org/usage-policy.php) · [satellite.js](https://github.com/shashwatak/satellite-js)
- Los aviones usan el adaptador `SimulatedAircraft.positions(bbox, time)`. Un proveedor autorizado puede implementar ese mismo contrato de posiciones. La integración operativa de OpenSky requiere su autorización escrita. [Condiciones de OpenSky](https://opensky-network.org/about/terms-of-use)
- Elementos GP de CelesTrak y propagación local con satellite.js. El paso previsto expresa elevación geométrica sobre el horizonte. [Política de CelesTrak](https://celestrak.org/usage-policy.php) · [satellite.js](https://github.com/shashwatak/satellite-js)
- Tráfico aéreo en vivo por ADS-B comunitario, en formato ADSBexchange v2: [adsb.fi open data](https://github.com/adsbfi/opendata) (solo uso personal y no comercial; requiere citar adsb.fi; límite de 1 solicitud por segundo, y el servidor consulta una región cada 8 segundos como máximo) con [adsb.lol](https://api.adsb.lol/docs) como respaldo. Si ambos fallan, la capa cae a `SimulatedAircraft.positions(bbox, time)`, que se marca como simulación en `meta.mode`. En modo demo siempre se usa la simulación. Una aplicación comercial necesita acuerdo con el proveedor.
- Modelo, matrícula, aerolínea, ruta y fotografía de la aeronave seleccionada: [adsbdb](https://www.adsbdb.com) (fotos de [airport-data.com](https://www.airport-data.com)). Sus datos de ruta no deben copiarse a otras bases de datos, por eso solo se guardan en caché temporal (7 días la aeronave, 6 horas la ruta).
