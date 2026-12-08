<script setup>
import {
  computed,
  nextTick,
  onBeforeUnmount,
  ref,
  shallowRef,
  watch,
} from "vue";
import { api, latestRequest } from "../services/api.js";
import {
  cityLabel,
  dayBars,
  formatPopulation,
  mmiColor,
  mmiRoman,
  pagerColor,
  pagerLabel,
  sequenceSummary,
} from "../services/quake.js";
const props = defineProps({ detail: { type: Object, required: true } });
defineEmits(["close", "map"]);
const card = ref(null),
  extra = shallowRef(null),
  photos = shallowRef([]),
  photoIndex = ref(0),
  failed = ref(false),
  detailRequest = latestRequest(),
  photoRequest = latestRequest();
// La ficha ampliada y la foto llegan por separado: la ficha básica ya está en pantalla.
watch(
  () => props.detail.id,
  (id) => {
    extra.value = null;
    photos.value = [];
    photoIndex.value = 0;
    failed.value = false;
    // El panel se desplaza: la ficha queda a la vista al elegir un sismo.
    nextTick(() => card.value?.scrollIntoView({ block: "nearest" }));
    const path = "layers/earthquakes/" + encodeURIComponent(id);
    detailRequest.run(
      (signal) => api(path + "/details", {}, signal),
      (response) => {
        extra.value = response.data;
      },
      () => {
        failed.value = true;
      },
    );
    // En demostración no hay foto del lugar: no se pide (evita respuestas 503 esperadas).
    if (!props.detail.demo)
      photoRequest.run(
        (signal) => api(path + "/photo", {}, signal),
        (response) => {
          photos.value = response.data?.photos || [];
        },
        () => {},
      );
  },
  { immediate: true },
);
onBeforeUnmount(() => {
  detailRequest.cancel();
  photoRequest.cancel();
});
const photo = computed(() => photos.value[photoIndex.value]);
const next = (step) => {
  photoIndex.value =
    (photoIndex.value + step + photos.value.length) % photos.value.length;
};
const local = (d) => new Date(d).toLocaleString("es-CL");
const sequence = computed(() => extra.value?.sequence),
  bars = computed(() => dayBars(sequence.value?.after.per_day || []));
</script>
<template>
  <article ref="card" class="detail quake-card" aria-label="Ficha del sismo">
    <button class="close" aria-label="Cerrar ficha" @click="$emit('close')">
      ×
    </button>
    <figure v-if="photo" class="place-photo">
      <img
        :src="photo.url"
        :alt="photo.alt"
        loading="lazy"
        referrerpolicy="no-referrer"
      />
      <figcaption>
        Foto de
        <a
          :href="photo.author_url || photo.page_url"
          target="_blank"
          rel="noopener"
          >{{ photo.author || "autor desconocido" }}</a
        >
        en
        <a :href="photo.page_url" target="_blank" rel="noopener">{{
          photo.provider
        }}</a>
        <template v-if="photo.license">
          ·
          <a
            v-if="photo.license_url"
            :href="photo.license_url"
            target="_blank"
            rel="noopener license"
            >{{ photo.license }}</a><span v-else>{{ photo.license }}</span>
        </template>
        <span v-if="photo.distance_km != null">
          · a {{ photo.distance_km.toLocaleString("es-CL") }} km del
          epicentro</span
        >
        <span v-if="photos.length > 1" class="photo-nav">
          <button aria-label="Foto anterior" @click="next(-1)">‹</button>
          {{ photoIndex + 1 }}/{{ photos.length }}
          <button aria-label="Foto siguiente" @click="next(1)">›</button>
        </span>
      </figcaption>
    </figure>
    <small>Ficha sísmica · USGS</small>
    <h3>{{ detail.place }}</h3>
    <button class="quake-map-open" @click="$emit('map')">
      Ver mapa del sismo
    </button>
    <p>
      <b>M {{ detail.magnitude ?? "sin determinar" }}</b>
      {{ extra?.magnitude_type }}
      · {{ detail.depth_km }} km de profundidad
    </p>
    <p>{{ local(detail.occurred_at) }} · hora local</p>
    <p v-if="extra?.tsunami" class="tsunami" role="alert">
      Evento con aviso de tsunami emitido por USGS. Consulta a las autoridades
      locales.
    </p>
    <dl v-if="extra" class="quake-facts">
      <template v-if="extra.shaking">
        <dt>Intensidad máxima</dt>
        <dd>
          <i
            class="mmi"
            :style="{ background: mmiColor(extra.shaking.mmi) }"
            aria-hidden="true"
            >{{ mmiRoman(extra.shaking.mmi) }}</i
          >
          {{ extra.shaking.name }} · {{ extra.shaking.mmi }}
        </dd>
      </template>
      <template v-if="extra.felt?.reports">
        <dt>Lo sintieron</dt>
        <dd>
          {{ extra.felt.reports.toLocaleString("es-CL") }} reportes
          <template v-if="extra.felt.cdi"> · IMM {{ extra.felt.cdi }}</template>
        </dd>
      </template>
      <template v-if="extra.pager_alert">
        <dt>Impacto estimado (PAGER)</dt>
        <dd :style="{ color: pagerColor(extra.pager_alert) }">
          {{ pagerLabel(extra.pager_alert) }}
        </dd>
      </template>
      <template v-if="extra.significance != null">
        <dt>Significancia</dt>
        <dd>{{ extra.significance }}</dd>
      </template>
      <template v-if="extra.stations">
        <dt>Estaciones</dt>
        <dd>
          {{ extra.stations }}
          <template v-if="extra.gap_deg != null">
            · brecha {{ extra.gap_deg }}°</template
          >
        </dd>
      </template>
      <template v-if="extra.status">
        <dt>Estado</dt>
        <dd>{{ extra.status === "reviewed" ? "Revisado" : "Automático" }}</dd>
      </template>
    </dl>
    <p v-else-if="failed" role="status">
      Datos ampliados no disponibles por ahora.
    </p>
    <p v-else>Cargando datos ampliados…</p>
    <p v-if="extra && detail.demo" class="demo-note">
      Sismo sintético de demostración: USGS no publica su intensidad, reportes
      ni alerta PAGER, así que no se muestran.
    </p>
    <section v-if="extra?.nearby_cities?.length">
      <h4>Ciudades cercanas</h4>
      <ul class="cities">
        <li v-for="c in extra.nearby_cities" :key="c.name">
          <span
            >{{ cityLabel(c) }} <b>{{ c.name }}</b></span
          >
          <small>{{ formatPopulation(c.population) }}</small>
        </li>
      </ul>
    </section>
    <section v-if="sequence">
      <h4>Secuencia sísmica</h4>
      <p>{{ sequenceSummary(sequence) }}</p>
      <div v-if="sequence.after.count" class="bars" aria-hidden="true">
        <i
          v-for="(h, i) in bars"
          :key="i"
          :style="{ height: 4 + h * 28 + 'px' }"
          :title="'Día ' + (i + 1) + ': ' + sequence.after.per_day[i]"
        ></i>
      </div>
      <small v-if="sequence.after.strongest"
        >Mayor réplica: M {{ sequence.after.strongest.magnitude }} a
        {{ sequence.after.strongest.distance_km }} km del epicentro.</small
      >
      <small v-if="sequence.before.strongest"
        >Mayor sismo previo: M {{ sequence.before.strongest.magnitude }} el
        {{ local(sequence.before.strongest.occurred_at) }}.</small
      >
      <small>Archivo local del USGS: puede no incluir sismos débiles.</small>
    </section>
    <details v-if="extra?.tectonic_summary">
      <summary>Contexto tectónico</summary>
      <p>{{ extra.tectonic_summary }}</p>
    </details>
    <small
      >{{ detail.coordinates.slice(0, 2).reverse().join("°, ") }}° ·
      {{ detail.id }}</small
    ><a v-if="detail.url" :href="detail.url" target="_blank" rel="noopener"
      >Ficha en USGS ↗</a
    >
  </article>
</template>
<style scoped>
.quake-card {
  position: relative;
}
.quake-card > .close {
  position: absolute;
  top: 6px;
  right: 6px;
  z-index: 1;
}
.place-photo {
  margin: 0 0 8px;
}
.place-photo figcaption a {
  display: inline;
  margin: 0;
}
.place-photo img {
  display: block;
  width: 100%;
  height: 130px;
  object-fit: cover;
  border-radius: 10px;
}
.place-photo figcaption {
  margin-top: 3px;
  font-size: 0.72rem;
  color: var(--muted);
}
.photo-nav {
  float: right;
}
.photo-nav button {
  border: 0;
  background: none;
  color: inherit;
  cursor: pointer;
  padding: 0 4px;
}
.tsunami {
  padding: 5px 8px;
  border-radius: 8px;
  background: #4a1d24;
  color: #ffc2c2;
  font-weight: 600;
}
.quake-facts {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 3px 10px;
  margin: 0.5rem 0;
  font-size: 0.84rem;
}
.quake-facts dt {
  color: var(--muted);
}
.quake-facts dd {
  margin: 0;
  text-align: right;
}
.mmi {
  display: inline-block;
  min-width: 1.6em;
  padding: 0 4px;
  border-radius: 4px;
  color: #111;
  font-style: normal;
  font-weight: 700;
  text-align: center;
}
h4 {
  margin: 0.7rem 0 0.2rem;
  font-size: 0.9rem;
}
.cities {
  list-style: none;
  margin: 0;
  padding: 0;
  font-size: 0.84rem;
}
.cities li {
  display: flex;
  justify-content: space-between;
  gap: 8px;
}
.bars {
  display: flex;
  align-items: flex-end;
  gap: 3px;
  height: 34px;
  margin: 4px 0;
}
.bars i {
  flex: 1;
  background: #b6e7ef;
  border-radius: 2px 2px 0 0;
}
section small,
details p {
  display: block;
}
</style>
