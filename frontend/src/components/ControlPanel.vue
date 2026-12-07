<script setup>
defineProps({
  obs: Object,
  result: Object,
  detail: Object,
  busy: Boolean,
  error: String,
});
defineEmits(["range", "bin", "mag", "event", "more", "clear", "refresh"]);
const local = (d) => new Date(d).toLocaleString("es-CL");
</script>
<template>
  <section>
    <h2>Radar de sismos</h2>
    <div class="row">
      <button
        v-for="d in [1, 7, 30]"
        :key="d"
        :aria-pressed="obs.days === d && !obs.from"
        @click="$emit('range', d)"
      >
        {{ d === 1 ? "24 h" : d + " días" }}
      </button>
      <label
        >Magnitud mínima<select
          :value="obs.mag"
          @change="$emit('mag', Number($event.target.value))"
        >
          <option v-for="m in [4.5, 5, 6, 7]" :key="m">{{ m }}</option>
        </select></label
      >
    </div>
    <p v-if="error" role="status">{{ error }}</p>
    <template v-if="result"
      ><div class="sub">
        <b>{{ result.meta.total }} eventos</b
        ><span
          >USGS ·
          {{
            result.meta.demo
              ? "Demo"
              : result.meta.status === "fresh"
                ? "Actualizado"
                : result.meta.status === "stale"
                  ? "Desactualizado"
                  : "Indisponible"
          }}</span
        >
      </div>
      <div class="timeline" aria-label="Actividad por intervalo">
        <button
          v-for="b in result.data.timeline"
          :key="b.from"
          :aria-label="local(b.from) + ' · ' + b.count + ' sismos'"
          :title="local(b.from) + ' · ' + b.count"
          :style="{
            '--h':
              4 +
              (36 * b.count) /
                Math.max(1, ...result.data.timeline.map((i) => i.count)) +
              'px',
          }"
          @click="$emit('bin', b)"
        ></button>
      </div>
      <small
        >{{ local(result.data.timeline[0]?.from) }} –
        {{ local(result.data.timeline.at(-1)?.to) }} · hora local</small
      >
      <button v-if="obs.from" @click="$emit('range', obs.days)">
        Restablecer intervalo
      </button>
      <div class="events">
        <button
          v-for="e in result.data.events"
          :key="e.id"
          :aria-pressed="obs.event === e.id"
          @click="$emit('event', e.id)"
        >
          <b>M {{ e.magnitude.toFixed(1) }}</b
          ><span>{{ e.place }}</span>
        </button>
      </div>
      <button
        v-if="result.meta.next_cursor"
        @click="$emit('more')"
        :disabled="busy"
      >
        Más eventos
      </button>
      <p v-if="!result.meta.total">Sin eventos en esta selección.</p>
      <small v-if="result.meta.coverage?.[0]">Archivo local desde {{ local(result.meta.coverage[0]) }} hasta {{ local(result.meta.coverage[1]) }} · hora local</small>
      <button :disabled="busy" @click="$emit('refresh')">Actualizar radar</button>
      <small v-if="result.meta.fetched_at"
        >Última consulta {{ local(result.meta.fetched_at) }}</small
      ></template
    >
    <p v-else-if="busy">Cargando sismos…</p>
    <article v-if="detail" class="detail">
      <button class="close" aria-label="Cerrar ficha" @click="$emit('clear')">
        ×</button
      ><small>Ficha sísmica · USGS</small>
      <h3>{{ detail.place }}</h3>
      <p>M {{ detail.magnitude }} · {{ detail.depth_km }} km de profundidad</p>
      <p>{{ local(detail.occurred_at) }} · hora local</p>
      <small
        >{{ detail.coordinates.slice(0, 2).reverse().join("°, ") }}° ·
        {{ detail.id }}</small
      ><a v-if="detail.url" :href="detail.url" target="_blank" rel="noopener"
        >Ficha en USGS ↗</a
      >
    </article>
  </section>
</template>
