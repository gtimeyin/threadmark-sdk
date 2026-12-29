<script lang="ts">
  interface Props { label: string; count?: number; disabled?: boolean }
  let {label, count = 1, disabled = false}: Props = $props();
  let added = $state(0);
</script>
<button {disabled} onclick={() => added++}>{label} · {count + added}</button>
<style>
  button { padding:12px 18px; border:1px solid #035d47; border-radius:6px; background:#f0faf5; color:#035d47; font:600 16px system-ui }
</style>
