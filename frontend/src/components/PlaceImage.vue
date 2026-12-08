<script setup>
import { computed, ref, watch } from "vue";
import {
  ATTRIBUTION_TEXT,
  DEMO_TILES,
  satelliteCrop,
} from "../services/quakeMap.js";

// Imagen del lugar del sismo, en la ficha y en el mapa. Fotos reales (Commons, Wikidata,
// Pexels, Unsplash) con autor, licencia y distancia al epicentro. Si no hay ninguna o no
// cargan, la vista satelital Sentinel-2 real del epicentro: nunca un hueco ni una foto falsa.
const props = defineProps({
  photos: { type: Array, default: () => [] },
  center: { type: Array, required: true },
  demo: Boolean,
  loading: Boolean,
});
const broken = ref(new Set()),
  index = ref(0);
watch(
  () => props.photos,
  () => {
    broken.value = new Set();
    index.value = 0;
  },
);
const usable = computed(() =>
  props.photos.filter((p) => !broken.value.has(p.url)),
);
const photo = computed(() => usable.value[index.value % usable.value.length]);
// Una foto que no carga (enlace roto, límite del servidor) se descarta y pasa la siguiente.
function failed(url) {
  broken.value = new Set([...broken.value, url]);
  index.value = 0;
}
const next = (step) => {
  index.value =
    (index.value + step + usable.value.length) % usable.value.length;
};
const crop = computed(() =>
  satelliteCrop(props.center, {
    template: props.demo ? DEMO_TILES.satellite : undefined,
  }),
);
const km = (v) => v.toLocaleString("es-CL");
</script>
<template>
  <figure v-if="photo" class="place-image">
    <img
      :key="photo.url"
      :src="photo.url"
      :alt="photo.alt"
      referrerpolicy="no-referrer"
      @error="failed(photo.url)"
    />
    <figcaption>
      <span v-if="photo.near" class="where"
        >Cerca de {{ photo.near }} · a {{ km(photo.distance_km) }} km del
        epicentro</span
      >
      <span v-else-if="photo.distance_km != null" class="where"
        >A {{ km(photo.distance_km) }} km del epicentro</span
      >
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
      <span v-if="usable.length > 1" class="photo-nav">
        <button aria-label="Foto anterior" @click="next(-1)">‹</button>
        {{ (index % usable.length) + 1 }}/{{ usable.length }}
        <button aria-label="Foto siguiente" @click="next(1)">›</button>
      </span>
    </figcaption>
  </figure>
  <figure v-else-if="!loading" class="place-image satellite">
    <div
      class="crop"
      role="img"
      :aria-label="`Vista satelital Sentinel-2 del epicentro, ${km(crop.widthKm)} km de ancho`"
    >
      <img
        v-for="t in crop.tiles"
        :key="t.url"
        :src="t.url"
        alt=""
        :style="{
          left: t.left + '%',
          top: t.top + '%',
          width: t.width + '%',
          height: t.height + '%',
        }"
      />
      <i class="pin" aria-hidden="true"></i>
      <span class="scale">{{ km(crop.widthKm) }} km</span>
    </div>
    <figcaption>
      <span class="where">Vista satelital del epicentro</span>
      Sin fotos publicadas del lugar. {{ ATTRIBUTION_TEXT.satellite }}
    </figcaption>
  </figure>
</template>
<style scoped>
.place-image {
  margin: 0 0 8px;
}
.place-image > img,
.crop {
  display: block;
  width: 100%;
  aspect-ratio: 16 / 9;
  object-fit: cover;
  border-radius: 8px;
  background: #0a1a2e;
}
.crop {
  position: relative;
  overflow: hidden;
}
.crop img {
  position: absolute;
  max-width: none;
}
.crop .pin {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 12px;
  height: 12px;
  margin: -6px 0 0 -6px;
  border-radius: 50%;
  background: #ff2d4f;
  border: 2px solid #fff;
  box-shadow: 0 0 0 5px #ff2d4f40;
}
.crop .scale {
  position: absolute;
  right: 6px;
  bottom: 5px;
  padding: 1px 6px;
  border-radius: 4px;
  background: #000a;
  font-size: 0.7rem;
  color: #fff;
}
figcaption {
  margin-top: 4px;
  font-size: 0.72rem;
  color: var(--muted);
}
figcaption a {
  display: inline;
  margin: 0;
}
.where {
  display: block;
  color: var(--text, #f4eaf6);
  font-weight: 600;
}
.photo-nav {
  float: right;
}
.photo-nav button {
  padding: 0 4px;
  background: none;
  border: 0;
  color: inherit;
  cursor: pointer;
}
</style>
