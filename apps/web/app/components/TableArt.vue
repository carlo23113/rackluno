<script setup lang="ts">
defineProps<{ playing: boolean }>()
const id = useId()
const balls = [
  [0, 0, '#ffce44'],
  [1, -1, '#ed6b4f'],
  [1, 1, '#f7faf7'],
  [2, -2, '#4778e8'],
  [2, 0, '#131926'],
  [2, 2, '#ffc34a'],
  [3, -3, '#fff7e7'],
  [3, -1, '#f0842b'],
  [3, 1, '#844989'],
  [3, 3, '#ef5f49'],
] as const
</script>
<template>
  <svg class="table-art" viewBox="0 0 126 74" fill="none" aria-hidden="true">
    <defs>
      <linearGradient :id="id + 'rim'" x2="0" y2="1">
        <stop stop-color="#37444b" />
        <stop offset="1" stop-color="#172729" />
      </linearGradient>
      <radialGradient :id="id + 'felt'" r=".69">
        <stop stop-color="white" stop-opacity=".09" />
        <stop offset=".73" stop-color="#001922" stop-opacity=".06" />
        <stop offset="1" stop-color="#001922" stop-opacity=".42" />
      </radialGradient>
    </defs>
    <rect x="1" y="4" width="124" height="69" rx="10" fill="#0c1e21" />
    <rect
      x="1"
      y="1"
      width="124"
      height="68"
      rx="10"
      :fill="'url(#' + id + 'rim)'"
    />
    <rect x="7" y="7" width="112" height="56" rx="5" fill="currentColor" />
    <rect
      x="9"
      y="9"
      width="108"
      height="52"
      rx="4"
      :fill="'url(#' + id + 'felt)'"
      stroke="#092c2d"
      stroke-opacity=".35"
      stroke-width="2"
    />
    <path
      d="M36 11V59M36 24a11 11 0 1 0 0 22"
      stroke="white"
      stroke-opacity=".38"
      stroke-width=".7"
    />
    <path
      d="M21 4H55M76 4H110M21 66H55M76 66H110"
      stroke="#f2d9a5"
      stroke-dasharray="1.4 13"
      stroke-width="1.3"
    />
    <g v-for="x in [9, 63, 117]" :key="x" fill="#09161a" stroke="#ffffff23">
      <circle :cx="x" cy="9" r="4.3" />
      <circle :cx="x" cy="61" r="4.3" />
    </g>
    <circle cx="36" cy="35" r="3" fill="#fffdf4" />
    <g v-if="playing">
      <circle cx="53" cy="46" r="3" fill="#ffcc37" />
      <circle cx="73" cy="18" r="3" fill="#ff7658" />
      <circle cx="85" cy="41" r="3" fill="#111820" />
    </g>
    <g v-else>
      <circle
        v-for="([x, y, c], i) in balls"
        :key="i"
        :cx="78 + x * 5"
        :cy="35 + y * 2.9"
        r="2.85"
        :fill="c"
        stroke="#0003"
        stroke-width=".4"
      />
    </g>
  </svg>
</template>
