<script setup lang="ts">
import { ref } from "vue";
const props = withDefaults(defineProps<{ label: string; count: number; disabled?: boolean; tone?: "primary" | "quiet" }>(), { tone:"primary" });
const done = ref(false);
</script>
<template>
  <button :disabled="disabled" :class="tone" @click="done = true">{{ done ? "Reviewed" : props.label }} · {{ count }}</button>
</template>
<style scoped>
button { padding:12px 18px; background:#035d47; border:1px solid #035d47; border-radius:6px; color:white; font:600 16px system-ui }
.quiet { color:#035d47; background:white }
</style>
