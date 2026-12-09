# Aura Pulse

Observatorio web en español con dos escenas: un globo 3D con los sismos del último mes publicados por el USGS y un explorador del Sistema Solar con las posiciones calculadas para cualquier fecha.

**Demo:** <https://aura-pulse-xlce.onrender.com> (plan gratuito: la primera visita puede tardar cerca de un minuto en despertar el servidor).

![Globo con los sismos de los últimos 30 días](docs/capturas/globo.jpg)

## Qué hace

- **Sismos de todo el mundo**, sincronizados cada 3 minutos desde el USGS. Se filtran por país, magnitud y periodo (24 horas, 7 o 30 días), con un histograma de actividad.
- **Ficha de cada sismo** con magnitud, profundidad, réplicas y sismos previos calculados en PostGIS, fotos del lugar desde Wikimedia Commons y un mapa 3D de la zona con relieve, placas tectónicas y fallas activas.
- **Capas en vivo** sobre el globo: clima (Open-Meteo), Estación Espacial Internacional (CelesTrak) y tráfico aéreo por ADS-B, con simulación de respaldo.
- **Sistema Solar** con el Sol, los ocho planetas, la Luna, dos asteroides y dos cometas, en escala real o didáctica y con un reloj ajustable.
- **La URL guarda la vista completa** (escena, país, cámara, sismo, capas y fechas), así que cualquier estado se comparte con un enlace.
- **Modo demostración** sin red, con datos locales y reloj fijo. Lo usan los tests y las capturas de referencia.

| Ficha de un sismo en Chile | Saturno en escala didáctica |
|---|---|
| ![Ficha de un sismo con foto del lugar](docs/capturas/sismo.jpg) | ![Saturno y sus anillos](docs/capturas/saturno.jpg) |

## Stack

| Parte | Tecnologías |
|---|---|
| Backend | Ruby 3.2, Rails 8.1 en modo API, Solid Queue, Puma con Thruster |
| Base de datos | PostgreSQL 15 con PostGIS |
| Frontend | Vue 3, Vite 7, globe.gl y three.js, MapLibre GL, Astronomy Engine, satellite.js |
| Tests | Minitest, `node:test` y Playwright (e2e en escritorio y móvil, con regresión visual) |
| Infraestructura | Docker Compose, GitHub Actions, Render y Neon |

## Cómo está construido

- `backend/` expone una API REST en `/api/v1`. Un job de Solid Queue ingiere el feed del USGS y PostGIS resuelve los filtros geográficos (país, rectángulo de vista y secuencia sísmica en 150 km).
- Cada proveedor externo pasa por `ProviderSnapshot`, que guarda la última respuesta, serializa las consultas con un bloqueo de fila y controla la caducidad y la suspensión ante errores HTTP. Así se respetan los límites de cada servicio y la app sigue respondiendo si uno cae.
- `frontend/` es Vue 3 sin router ni store: el estado de la observación vive en la URL. La lógica pura (geometría, órbitas, filtros) está en `src/services/` y tiene sus propios tests.
- En producción, una sola imagen Docker (`Dockerfile` en la raíz) compila el frontend y lo sirve desde Rails, en el mismo origen que la API.

## Ejecutar en local

Requisitos: Docker Engine y Docker Compose v2. Desde la raíz del repositorio:

```bash
docker compose up -d --build
```

Abre <http://127.0.0.1:5173>. La primera sincronización con el USGS tarda uno o dos minutos.

Para el modo demostración, sin red y con el reloj fijo en el 7 de diciembre de 2026, usa un proyecto aparte:

```bash
COMPOSE_PROJECT_NAME=aura-demo AURA_DEMO=1 WEB_PORT=5185 API_PORT=3015 docker compose up -d --build
```

Las variables opcionales (chat con Flowise y claves de Pexels y Unsplash) y el desarrollo con recarga de código están en la [documentación técnica](docs/tecnico.md).

## Tests

Con el stack demo levantado:

```bash
docker compose exec -T -e RAILS_ENV=test -e AURA_DEMO=0 -e PARALLEL_WORKERS=1 \
  -e DATABASE_URL=postgresql://postgres:password@db:5432/aura_pulse_test api bin/rails db:prepare test
cd frontend
npm ci && npm run lint && npm run format:check && npm test && npm run build
APP_URL=http://127.0.0.1:5185 npm run test:e2e:docker
```

GitHub Actions ejecuta lo mismo en cada push.

## Despliegue

La [demo](https://aura-pulse-xlce.onrender.com) corre en el plan gratuito de [Render](https://render.com), con la base de datos en [Neon](https://neon.com) (PostgreSQL con PostGIS).

1. En Neon, crea un proyecto y copia la cadena de conexión directa (sin pooler).
2. En Render, crea un Blueprint desde este repositorio. `render.yaml` define el servicio y pide `DATABASE_URL`.
3. Al arrancar, el contenedor prepara la base (`db:prepare aura:prepare`), importa países y fallas, y lanza la primera sincronización con el USGS.

En el plan gratuito, Render apaga el servicio tras 15 minutos sin visitas y la siguiente visita tarda cerca de un minuto. El chat de Flowise no está activo en la demo.

## Documentación técnica

Contratos de la API, flujos de sincronización, migración de instalaciones anteriores y detalles de cada capa: [docs/tecnico.md](docs/tecnico.md).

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
- Elementos GP de CelesTrak y propagación local con satellite.js (posición, velocidad, periodo, perigeo y apogeo, iluminación solar con sombra cilíndrica de la Tierra y círculo de visibilidad). El paso previsto expresa elevación geométrica sobre el horizonte. [Política de CelesTrak](https://celestrak.org/usage-policy.php) · [satellite.js](https://github.com/shashwatak/satellite-js)
- Tráfico aéreo en vivo por ADS-B comunitario, en formato ADSBexchange v2: [adsb.fi open data](https://github.com/adsbfi/opendata) (solo uso personal y no comercial; requiere citar adsb.fi; límite de 1 solicitud por segundo, y el servidor consulta una región cada 8 segundos como máximo) con [adsb.lol](https://api.adsb.lol/docs) como respaldo. Si ambos fallan, la capa cae a `SimulatedAircraft.positions(bbox, time)`, que se marca como simulación en `meta.mode`. En modo demo siempre se usa la simulación. Una aplicación comercial necesita acuerdo con el proveedor.
- Modelo, matrícula, aerolínea, ruta y fotografía de la aeronave seleccionada: [adsbdb](https://www.adsbdb.com) (fotos de [airport-data.com](https://www.airport-data.com)). Sus datos de ruta no deben copiarse a otras bases de datos, por eso solo se guardan en caché temporal (7 días la aeronave, 6 horas la ruta).
- Texturas de planetas, Vía Láctea y anillos: adaptaciones de [Solar System Scope / INOVE](https://www.solarsystemscope.com/textures/), bajo [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- Posiciones de planetas y Luna con [Astronomy Engine](https://github.com/cosinekitty/astronomy). Elementos orbitales y diámetros de Vesta, Eros, Halley y 67P de [JPL Horizons](https://ssd.jpl.nasa.gov/horizons/) y [JPL SBDB](https://ssd-api.jpl.nasa.gov/doc/sbdb.html).

## Licencia

El código está bajo la [licencia MIT](LICENSE). Los datos, texturas e imágenes conservan sus propias licencias, indicadas arriba. Algunas (Sentinel-2 cloudless, Open-Meteo y adsb.fi) solo permiten uso no comercial.

---

Desarrollado por José Tomás Torres Cortés · [GitHub](https://github.com/Tomy-13)
