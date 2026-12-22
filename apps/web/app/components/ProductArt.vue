<script setup lang="ts">
import type { ProductThumbnail } from '@rackluno/shared'
const props = defineProps<{
  name: string
  category: string
  thumbnail: ProductThumbnail
}>()
const art = computed(() => {
  if (props.thumbnail !== 'auto') return props.thumbnail
  const text = props.name + ' ' + props.category
  if (/\bwater\b/i.test(text)) return 'water'
  if (/\b(coffee|espresso|latte|cappuccino)\b/i.test(text)) return 'coffee'
  if (/\b(beers?|lager|pilsner)\b/i.test(text)) return 'beer'
  if (/\b(fries|snacks?|chips|nachos|popcorn)\b/i.test(text)) return 'snacks'
  if (
    /\b(tea|juice|lemonade|soda|cola|drinks?|beverages?|shakes?)\b/i.test(text)
  )
    return 'drink'
  if (
    /\b(food|meals?|sandwich|toast|burgers?|pizza|rice|chicken|pasta)\b/i.test(
      text,
    )
  )
    return 'food'
  return 'item'
})
</script>
<template>
  <span class="product-art" :data-art="art" aria-hidden="true">
    <svg viewBox="0 0 112 82" fill="none">
      <ellipse cx="56" cy="73" rx="33" ry="4" fill="#152638" opacity=".12" />
      <g v-if="art === 'water'" transform="rotate(10 56 40)">
        <rect x="47" y="5" width="18" height="9" rx="3" fill="#1478b9" />
        <path
          d="M48 14H64V19Q74 25 74 31V66Q74 74 67 74H45Q38 74 38 66V31Q38 25 48 19Z"
          fill="#94d9f6"
          stroke="#448fbb"
        />
        <path
          d="M43 29L51 21M43 61V67"
          stroke="white"
          stroke-width="4"
          stroke-linecap="round"
        />
        <path d="M39 35H73V57H39Z" fill="#fdfefe" />
        <path d="M56 38Q44 52 56 53Q68 52 56 38" fill="#2585be" />
      </g>
      <g v-else-if="art === 'food'" stroke-linejoin="round" stroke-width="3">
        <path
          d="M11 42L56 17L101 42V52L56 73L11 52Z"
          fill="#c4773a"
          stroke="#ae5e2d"
        />
        <path
          d="M12 39L57 20L99 38L94 49L79 52L69 61L55 60L43 61L33 52L18 51Z"
          fill="#6da438"
          stroke="#478437"
        />
        <path
          d="M14 34L55 17L97 35L86 46L53 56L19 44Z"
          fill="#ec6744"
          stroke="#d5482e"
        />
        <path
          d="M12 32L57 10L100 32V37L56 52L12 37Z"
          fill="#dc9348"
          stroke="#bb6e34"
        />
        <path d="M12 29L55 8L100 29L56 46Z" fill="#ffe1a0" stroke="#db9444" />
        <path
          d="M42 25L55 19M50 30L64 23M59 34L72 27"
          stroke="#e5ac5a"
          stroke-linecap="round"
        />
      </g>
      <g v-else-if="art === 'snacks'">
        <path
          v-for="(y, i) in [21, 9, 16, 6, 14, 9, 20]"
          :key="i"
          :d="'M' + (38 + i * 6) + ' 52L' + (29 + i * 9) + ' ' + y"
          :stroke="i % 2 ? '#f0a622' : '#ffcf55'"
          stroke-linecap="round"
          stroke-width="8"
        />
        <path d="M25 31Q56 52 87 31L78 71Q56 76 34 71Z" fill="#dc4f37" />
        <path d="M30 41L36 68L44 70L40 45Z" fill="#ff8361" />
        <circle cx="57" cy="56" r="10" fill="#ffdb70" />
        <path d="M52 56H62" stroke="#df4b38" stroke-width="4" />
      </g>
      <g v-else-if="art === 'coffee'">
        <ellipse cx="55" cy="67" rx="42" ry="8" fill="#c49167" />
        <ellipse cx="55" cy="65" rx="42" ry="7" fill="#ffe9c9" />
        <path
          d="M75 32H86C102 32 97 54 74 54"
          stroke="#d9a978"
          stroke-width="8"
        />
        <path
          d="M21 29H81Q81 68 51 68Q21 68 21 29"
          fill="#fff5e3"
          stroke="#d9a978"
          stroke-width="2"
        />
        <ellipse
          cx="51"
          cy="29"
          rx="29"
          ry="9"
          fill="#703c25"
          stroke="#ebc293"
          stroke-width="3"
        />
        <path d="M51 34Q34 25 51 27Q68 25 51 34" fill="#f9d4a6" />
        <path
          d="M43 15C48 10 38 9 43 4M57 15C62 10 52 9 57 4"
          stroke="#bb8658"
          stroke-width="3"
          stroke-linecap="round"
        />
      </g>
      <g v-else-if="art === 'beer'">
        <rect
          x="61"
          y="26"
          width="32"
          height="32"
          rx="10"
          stroke="#d79839"
          stroke-width="7"
        />
        <rect
          x="27"
          y="15"
          width="47"
          height="57"
          rx="6"
          fill="#f7b52e"
          stroke="#c57b20"
          stroke-width="3"
        />
        <path
          d="M37 36V61M50 36V61M63 36V61"
          stroke="#ffe391"
          stroke-linecap="round"
          stroke-width="6"
        />
        <path
          d="M26 23Q19 10 36 11Q43 -1 56 9Q72 4 77 18Q78 30 63 27H46V34Q41 40 37 34V27Q27 29 26 23"
          fill="#fff7e0"
          stroke="#dca452"
          stroke-width="2"
        />
      </g>
      <g v-else-if="art === 'drink'">
        <path
          d="M56 48L68 8L84 4"
          stroke="#39816a"
          stroke-linecap="round"
          stroke-width="4"
        />
        <path
          d="M32 21H80L74 72H38Z"
          fill="#ffefd0"
          stroke="#c77f29"
          stroke-width="2"
        />
        <path d="M36 29H76L71 69H41Z" fill="#c97122" />
        <path d="M39 43Q55 51 74 39L71 69H41Z" fill="#eb9a27" />
        <path
          d="M43 33L53 31L55 40L45 42ZM59 41L68 37L71 46L62 51Z"
          fill="#ffe8c599"
        />
        <circle
          cx="37"
          cy="24"
          r="12"
          fill="#fff1bd"
          stroke="#e59b23"
          stroke-width="3"
        />
        <path
          d="M27 24H47M37 14V34M30 17L44 31M30 31L44 17"
          stroke="#efb435"
          stroke-width="1.5"
        />
      </g>
      <g v-else stroke="currentColor" stroke-width="3" stroke-linejoin="round">
        <path
          d="M28 24L56 10L84 24V56L56 71L28 56Z"
          fill="currentColor"
          fill-opacity=".1"
        />
        <path d="M28 24L56 39L84 24M56 39V71M42 17L70 31V44" />
      </g></svg
  ></span>
</template>
<style scoped>
.product-art {
  display: grid;
  place-items: center;
  border-radius: 0.7rem;
  background: var(--tint);
  color: var(--accent);
  margin: 0.25rem 0;
}
.product-art svg {
  height: clamp(4rem, 6vw, 5.6rem);
  max-width: 100%;
}
[data-art='water'] {
  background: color-mix(in srgb, #62bbff 15%, var(--surface));
}
[data-art='snacks'] {
  background: color-mix(in srgb, #fa8666 14%, var(--surface));
}
[data-art='coffee'],
[data-art='beer'],
[data-art='food'],
[data-art='drink'] {
  background: color-mix(in srgb, #ffbb30 16%, var(--surface));
}
</style>
