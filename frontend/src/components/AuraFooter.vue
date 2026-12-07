<script setup>
defineProps({ solar: Boolean, demo: Boolean });
</script>
<template>
  <footer class="aura-footer">
    <span class="footer-brand">Aura Pulse</span>
    <span
      >© {{ new Date().getFullYear() }} <strong>Aura Pulse Interstellar</strong
      ><span class="rights"> · Todos los derechos reservados</span></span
    >
    <span class="footer-source"
      >{{ solar ? "Efemérides" : demo ? "Sismos de demostración" : "Sismos" }}
      <a
        v-if="!demo || solar"
        :href="
          solar
            ? 'https://github.com/cosinekitty/astronomy'
            : 'https://earthquake.usgs.gov/'
        "
        target="_blank"
        rel="noopener"
        >{{ solar ? "Astronomy Engine" : "USGS.gov" }} ↗</a
      ></span
    >
  </footer>
</template>
<style scoped>
.aura-footer {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px clamp(14px, 2.4vw, 42px);
  color: #b19cbe;
  font-size: 0.72rem;
  letter-spacing: 0.055em;
  border-top: 1px solid #b779e22e;
  background: #0d0914d9;
}
strong,
.footer-brand {
  color: #ebdeee;
  font-weight: 600;
}
.footer-brand {
  text-transform: uppercase;
  letter-spacing: 0.13em;
}
.footer-brand:before {
  content: "";
  display: inline-block;
  width: 6px;
  height: 6px;
  margin-right: 8px;
  border-radius: 50%;
  background: #f24ba1;
  box-shadow: 0 0 8px #ed45967a;
}
.footer-source a {
  color: #e9a4cd;
  text-decoration: none;
  margin-left: 0.35rem;
}
@media (max-width: 700px) {
  .rights,
  .footer-brand {
    display: none;
  }
  .aura-footer {
    font-size: 0.67rem;
    padding-block: 5px;
  }
}
</style>
