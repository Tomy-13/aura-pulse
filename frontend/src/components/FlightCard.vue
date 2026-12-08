<script setup>
import { computed, onBeforeUnmount, ref, shallowRef, watch } from "vue";
import { ArrowRight, LocateFixed, Plane, X } from "@lucide/vue";
import { api, latestRequest } from "../services/api.js";
import {
  altitudeColor,
  cardinal,
  flightLabel,
  isEmergency,
  squawkMeaning,
  toFeet,
  toKnots,
  verticalTrend,
} from "../services/aircraft.js";
const props = defineProps({ flight: { type: Object, required: true } });
defineEmits(["focus", "close"]);
const details = shallowRef(null),
  loading = ref(false),
  request = latestRequest();
const live = computed(() => props.flight.source === "live");
// Modelo y ruta no viajan en ADS-B: se consultan solo para el vuelo seleccionado.
watch(
  () => props.flight.id,
  (id) => {
    details.value = null;
    request.cancel();
    if (!live.value) return;
    loading.value = true;
    request.run(
      (signal) =>
        api(
          "layers/aircraft/" + id,
          { callsign: props.flight.callsign },
          signal,
        ),
      (response) => {
        details.value = response.data;
        loading.value = false;
      },
      () => {
        loading.value = false;
      },
    );
  },
  { immediate: true },
);
onBeforeUnmount(() => request.cancel());
const aircraft = computed(() => details.value?.aircraft),
  route = computed(() => details.value?.route);
const title = computed(() => flightLabel(props.flight));
const model = computed(() => {
  const a = aircraft.value;
  if (a?.manufacturer || a?.type)
    return [a.manufacturer, a.type].filter(Boolean).join(" ");
  return props.flight.type_description || props.flight.type || "";
});
const registration = computed(
  () => aircraft.value?.registration || props.flight.registration || "",
);
// Solo se muestran fotos servidas por HTTPS.
const photo = computed(() => {
  const url = aircraft.value?.url_photo_thumbnail;
  return typeof url === "string" && url.startsWith("https://") ? url : "";
});
const emergency = computed(() => isEmergency(props.flight));
const emergencyText = computed(
  () =>
    squawkMeaning[props.flight.squawk] ||
    (props.flight.emergency ? "emergencia declarada" : ""),
);
const metrics = computed(() => {
  const f = props.flight;
  const rows = [
    [
      "Altitud",
      f.altitude_m.toLocaleString("es-CL") +
        " m · " +
        toFeet(f.altitude_m).toLocaleString("es-CL") +
        " ft",
    ],
  ];
  if (Number.isFinite(f.speed_kmh))
    rows.push([
      "Velocidad",
      f.speed_kmh.toLocaleString("es-CL") +
        " km/h · " +
        toKnots(f.speed_kmh) +
        " kt",
    ]);
  rows.push([
    "Rumbo",
    Math.round(f.heading_deg) + "° " + cardinal(f.heading_deg),
  ]);
  if (Number.isFinite(f.vertical_rate_fpm))
    rows.push([
      "Rumbo vertical",
      (f.vertical_rate_fpm > 0 ? "+" : "") +
        f.vertical_rate_fpm.toLocaleString("es-CL") +
        " ft/min · " +
        verticalTrend(f.vertical_rate_fpm),
    ]);
  if (f.squawk) rows.push(["Squawk", f.squawk]);
  return rows;
});
</script>
<template>
  <aside
    class="flight-card"
    :class="{ alert: emergency }"
    aria-label="Ficha del vuelo seleccionado"
  >
    <header>
      <Plane
        aria-hidden="true"
        :style="{ color: altitudeColor(flight.altitude_m) }"
      />
      <div>
        <strong>{{ title }}</strong>
        <small
          >{{ live ? "En vivo" : "Simulación" }}
          <template v-if="route?.airline?.name">
            · {{ route.airline.name }}</template
          ></small
        >
      </div>
      <button
        class="icon-button"
        aria-label="Enfocar vuelo seleccionado"
        @click="$emit('focus')"
      >
        <LocateFixed /></button
      ><button
        class="icon-button"
        aria-label="Cerrar ficha de vuelo"
        @click="$emit('close')"
      >
        <X />
      </button>
    </header>
    <p v-if="emergency" class="emergency" role="alert">
      Código de {{ emergencyText }} ({{ flight.squawk }})
    </p>
    <div v-if="route?.origin && route?.destination" class="route">
      <span
        ><b>{{ route.origin.iata_code || route.origin.icao_code }}</b
        ><small>{{
          route.origin.municipality || route.origin.name
        }}</small></span
      >
      <ArrowRight aria-hidden="true" />
      <span
        ><b>{{ route.destination.iata_code || route.destination.icao_code }}</b
        ><small>{{
          route.destination.municipality || route.destination.name
        }}</small></span
      >
    </div>
    <div v-if="model || registration" class="model">
      <img
        v-if="photo"
        :src="photo"
        :alt="'Fotografía de ' + (registration || model)"
        loading="lazy"
        referrerpolicy="no-referrer"
      />
      <div>
        <b>{{ model }}</b>
        <small v-if="registration">Matrícula {{ registration }}</small>
        <small v-if="aircraft?.registered_owner">{{
          aircraft.registered_owner
        }}</small>
      </div>
    </div>
    <dl>
      <template v-for="[label, value] in metrics" :key="label">
        <dt>{{ label }}</dt>
        <dd>{{ value }}</dd>
      </template>
    </dl>
    <small class="credit">
      <template v-if="live"
        >ADS-B comunitario ·
        <a href="https://adsb.fi" target="_blank" rel="noopener">adsb.fi</a>
        <template v-if="loading"> · consultando ficha…</template>
        <template v-else-if="aircraft || route">
          · ficha de
          <a href="https://www.adsbdb.com" target="_blank" rel="noopener"
            >adsbdb</a
          ><template v-if="photo"> · foto airport-data.com</template></template
        ></template
      >
      <template v-else
        >Vuelo simulado: no corresponde a una aeronave real.</template
      >
    </small>
  </aside>
</template>
<style scoped>
.flight-card {
  position: absolute;
  top: 14px;
  right: 14px;
  width: min(330px, calc(100% - 28px));
  padding: 10px 12px 9px;
  border-radius: 14px;
  background: #101b24f2;
  border: 1px solid #568d89;
  color: #d0dfe5;
  font-size: 0.84rem;
  max-height: calc(100% - 28px);
  overflow: auto;
}
.flight-card.alert {
  border-color: #ff6b6b;
}
header {
  display: flex;
  align-items: center;
  gap: 9px;
}
header > div {
  flex: 1;
  min-width: 0;
}
header strong {
  display: block;
  color: #c1fff1;
  font-size: 1.05rem;
  letter-spacing: 0.02em;
}
header small,
.model small,
.route small,
.credit {
  color: #9fb4bd;
  font-size: 0.74rem;
}
header svg {
  width: 22px;
  height: 22px;
}
.emergency {
  margin: 8px 0 0;
  padding: 4px 8px;
  border-radius: 8px;
  background: #4a1d24;
  color: #ffc2c2;
  font-weight: 600;
}
.route {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin: 10px 0 2px;
}
.route span {
  display: grid;
  min-width: 0;
}
.route b {
  font-size: 1.3rem;
  letter-spacing: 0.04em;
  color: #fff4d6;
}
.route span:last-child {
  text-align: right;
}
.route svg {
  width: 20px;
  height: 20px;
  flex: none;
  color: #7ad7c8;
}
.model {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 8px 0 2px;
}
.model img {
  width: 92px;
  height: 56px;
  object-fit: cover;
  border-radius: 8px;
  flex: none;
}
.model b {
  display: block;
}
.model small {
  display: block;
}
dl {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 3px 12px;
  margin: 8px 0 6px;
}
dt {
  color: #9fb4bd;
}
dd {
  margin: 0;
  text-align: right;
  font-variant-numeric: tabular-nums;
  color: #eaf4f7;
}
.credit {
  display: block;
  line-height: 1.35;
}
.credit a {
  color: #9fd9d0;
}
@media (max-width: 720px) {
  .flight-card {
    top: auto;
    bottom: 64px;
    right: 7px;
    left: 7px;
    width: auto;
    max-height: 46%;
  }
}
</style>
