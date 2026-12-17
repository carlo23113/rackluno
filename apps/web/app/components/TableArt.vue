<script setup lang="ts">
defineProps<{ playing: boolean }>()
</script>
<template>
  <svg class="table-art" viewBox="0 0 100 58" fill="none" aria-hidden="true">
    <rect x="1" y="3" width="98" height="54" rx="8" fill="#112d29" />
    <rect x="1" y="1" width="98" height="53" rx="8" fill="#20443c" />
    <rect x="6" y="6" width="88" height="43" rx="4" fill="#006047" />
    <rect x="9" y="9" width="82" height="37" rx="2" fill="currentColor" />
    <path
      d="M29 9V46M29 18a9 9 0 1 0 0 18"
      stroke="#fff"
      stroke-opacity=".42"
      stroke-width=".65"
    />
    <g fill="#0a1716">
      <circle v-for="x in [8, 50, 92]" :key="x" :cx="x" cy="8" r="3.6" />
      <circle v-for="x in [8, 50, 92]" :key="'p' + x" :cx="x" cy="47" r="3.6" />
    </g>
    <path
      d="M18 3.6H43M57 3.6H82M18 51.6H43M57 51.6H82"
      stroke="#faf6d3"
      stroke-dasharray="1.2 10.8"
      stroke-width="1.2"
    />
    <circle cx="29" cy="27" r="2.5" fill="white" />
    <g v-if="playing">
      <circle cx="48" cy="37" r="2.5" fill="#ffd267" />
      <circle cx="70" cy="18" r="2.5" fill="#ff8c68" />
      <circle cx="64" cy="27" r="2.5" fill="#10211e" />
    </g>
    <path v-else d="M62 27L74 20V34Z" fill="#ffcf69" />
  </svg>
</template>
