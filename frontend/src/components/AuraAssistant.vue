<script setup>
import { computed, nextTick, onBeforeUnmount, ref } from "vue";
import { AudioLines, X, Send, Radio } from "@lucide/vue";
import { api } from "../services/api.js";
const props = defineProps({ summary: String });
const dialog = ref(null),
  trigger = ref(null),
  transcript = ref(null),
  field = ref(null);
const status = ref("loading"),
  messages = ref([]),
  draft = ref(""),
  busy = ref(false);
const abort = new AbortController();
const statusText = computed(
  () =>
    ({
      online: "Conectada a Flowise",
      offline: "Flowise sin configurar",
      error: "Conexión no disponible",
      loading: "Comprobando conexión…",
    })[status.value],
);
async function open() {
  dialog.value.showModal();
  try {
    status.value = (await api("chat", {}, abort.signal)).enabled
      ? "online"
      : "offline";
  } catch {
    status.value = "error";
  }
}
async function append(role, text) {
  messages.value.push({ role, text });
  await nextTick();
  if (transcript.value)
    transcript.value.scrollTop = transcript.value.scrollHeight;
}
async function send() {
  const message = draft.value.trim();
  if (!message || busy.value || status.value !== "online") return;
  busy.value = true;
  draft.value = "";
  await append("user", message);
  try {
    const response = await api("chat", {}, abort.signal, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message }),
    });
    await append("assistant", response.data.answer);
  } catch {
    await append(
      "status",
      "Flowise no pudo responder. Puedes volver a enviar tu pregunta.",
    );
    draft.value = message;
  } finally {
    busy.value = false;
    await nextTick();
    field.value?.focus();
  }
}
onBeforeUnmount(() => abort.abort());
</script>
<template>
  <button
    ref="trigger"
    class="assistant-trigger"
    aria-haspopup="dialog"
    aria-label="Abrir Aura IA"
    @click="open"
  >
    <AudioLines aria-hidden="true" /><span>Aura IA</span>
  </button>
  <dialog
    ref="dialog"
    class="assistant-dialog"
    aria-labelledby="assistant-title"
    @close="trigger?.focus()"
    @click="
      (e) => {
        if (e.target === dialog) dialog.close();
      }
    "
  >
    <div class="assistant-inner">
      <header>
        <AudioLines aria-hidden="true" />
        <div>
          <h2 id="assistant-title">Aura IA</h2>
          <small>{{ statusText }}</small>
        </div>
        <button
          class="icon-button"
          aria-label="Cerrar asistente"
          @click="dialog.close()"
        >
          <X />
        </button>
      </header>
      <div ref="transcript" class="transcript" role="log" aria-live="polite">
        <p v-if="status === 'online'">¿Qué quieres explorar?</p>
        <p v-else-if="status === 'offline'">
          La conversación con IA estará disponible al conectar Flowise. Puedes
          consultar tu observación actual.
        </p>
        <p v-else-if="status === 'error'">
          No se pudo conectar con el asistente. Puedes consultar tu observación
          actual.
        </p>
        <button class="summary-btn" @click="append('local', props.summary)">
          <Radio :size="15" /> Resumir mi observación
        </button>
        <article v-for="(m, i) in messages" :key="i" :class="m.role">
          <small>{{
            {
              user: "Tú",
              assistant: "Aura IA",
              local: "Resumen local",
              status: "Conexión",
            }[m.role]
          }}</small>
          <p>{{ m.text }}</p>
        </article>
        <small v-if="busy" role="status">Consultando a Flowise…</small>
      </div>
      <form @submit.prevent="send">
        <label class="sr-only" for="aura-question">Pregunta a Aura IA</label
        ><input
          ref="field"
          id="aura-question"
          v-model="draft"
          placeholder="Pregunta a Aura IA…"
          maxlength="2000"
          :disabled="status !== 'online'"
        /><button
          aria-label="Enviar pregunta"
          :disabled="busy || !draft.trim() || status !== 'online'"
        >
          <Send :size="17" />
        </button>
      </form>
    </div>
  </dialog>
</template>
