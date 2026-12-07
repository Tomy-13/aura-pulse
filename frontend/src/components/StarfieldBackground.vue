<script setup>
import { onMounted, onBeforeUnmount, ref } from "vue";

const canvas = ref(null);
let observer;

// A stable sky across scenes. Repaint only when its physical size changes.
function draw() {
  const node = canvas.value;
  const { width, height } = node.getBoundingClientRect();
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  node.width = Math.round(width * ratio);
  node.height = Math.round(height * ratio);
  const ctx = node.getContext("2d");
  if (!ctx) return;
  ctx.scale(ratio, ratio);
  let seed = 4049;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const colors = ["#d7c6fa", "#fdf6ff", "#adc5ed", "#d4b9d9"];
  const count = Math.round((width * height) / 740);
  for (let i = 0; i < count; i++) {
    const x = random() * width,
      y = random() * height,
      strength = random();
    const r = 0.3 + Math.pow(strength, 4) * 1.15;
    const color = colors[i % colors.length];
    ctx.globalAlpha = 0.25 + strength * 0.68;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 2 * Math.PI);
    ctx.fill();
    if (strength > 0.982) {
      const halo = ctx.createRadialGradient(x, y, 0, x, y, 5);
      halo.addColorStop(0, "#cfb8ff96");
      halo.addColorStop(1, "#b9a1ff00");
      ctx.fillStyle = halo;
      ctx.fillRect(x - 5, y - 5, 10, 10);
    }
  }
}
onMounted(() => {
  observer = new ResizeObserver(draw);
  observer.observe(canvas.value);
});
onBeforeUnmount(() => observer?.disconnect());
</script>
<template>
  <canvas ref="canvas" class="stars-canvas" aria-hidden="true"></canvas>
</template>
<style scoped>
.stars-canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  z-index: -1;
  background: radial-gradient(
    ellipse at 72% 44%,
    #221334 0%,
    #100b20 42%,
    #080611 84%
  );
}
</style>
