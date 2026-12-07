<script setup>
defineProps({ solar: Boolean });
</script>
<template>
  <div class="brand-wrapper" aria-label="Aura Pulse">
    <div class="main-logo">AURA<span>PULSE</span></div>
    <p class="tagline">
      {{
        solar
          ? "Exploración del Sistema Solar"
          : "Sistema de inteligencia sísmica global"
      }}
    </p>
  </div>
</template>
<style scoped>
@font-face {
  font-family: Audiowide;
  src: url("/fonts/audiowide.ttf") format("truetype");
  font-weight: 400;
  font-display: swap;
}
.main-logo {
  font:
    400 clamp(1.8rem, 3.1vw, 3.2rem)/1 Audiowide,
    sans-serif;
  letter-spacing: 0.025em;
  width: max-content;
  background: linear-gradient(#fff 28%, #dfc9fb 59%, #a970e8 98%);
  color: transparent;
  background-clip: text;
  filter: drop-shadow(0 0 9px #ae5dd142);
}
.main-logo span {
  color: #ef46a2;
  text-shadow: 0 0 13px #ed46994d;
}
.tagline {
  margin: 6px 0 0;
  font-size: clamp(0.63rem, 0.78vw, 0.76rem);
  font-weight: 600;
  color: #cbb8d7;
  letter-spacing: 0.17em;
  text-transform: uppercase;
}
@media (max-width: 700px) {
  .main-logo {
    font-size: 1.42rem;
  }
  .tagline {
    display: none;
  }
}
</style>
