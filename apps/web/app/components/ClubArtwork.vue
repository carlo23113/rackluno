<template>
  <svg
    class="club-art"
    viewBox="0 0 700 860"
    preserveAspectRatio="xMidYMid slice"
    aria-hidden="true"
  >
    <defs>
      <radialGradient id="cloth" cx=".48" cy=".42" r=".73">
        <stop stop-color="#14946e" />
        <stop offset=".6" stop-color="#066149" />
        <stop offset="1" stop-color="#01342e" />
      </radialGradient>
      <filter id="nap">
        <feTurbulence
          type="fractalNoise"
          baseFrequency=".77"
          numOctaves="3"
          stitchTiles="stitch"
        />
        <feColorMatrix type="saturate" values="0" />
      </filter>
      <radialGradient id="glaze" cx=".34" cy=".24" r=".77">
        <stop stop-color="white" stop-opacity=".24" />
        <stop offset=".4" stop-color="#fff" stop-opacity="0" />
        <stop offset=".68" stop-color="#171109" stop-opacity=".12" />
        <stop offset=".91" stop-color="#031210" stop-opacity=".54" />
        <stop offset="1" stop-color="#063831" stop-opacity=".34" />
      </radialGradient>
      <linearGradient id="maple" x2="0" y2="1">
        <stop stop-color="#885728" />
        <stop offset=".33" stop-color="#ffe2a7" />
        <stop offset=".55" stop-color="#edc283" />
        <stop offset="1" stop-color="#70431c" />
      </linearGradient>
      <radialGradient id="shade">
        <stop stop-color="#001b15" stop-opacity=".95" />
        <stop offset=".6" stop-color="#001b15" stop-opacity=".75" />
        <stop offset="1" stop-color="#001b15" stop-opacity="0" />
      </radialGradient>
      <g id="polish">
        <circle r="92" fill="url(#glaze)" />
        <path
          d="M-73-26Q-57-70-14-77Q-37-67-48-43Z"
          fill="white"
          opacity=".55"
        />
        <path d="M-40-50Q-28-72 5-76L-1-62Z" fill="white" opacity=".28" />
        <path d="M38 72Q65 60 78 26Q73 60 38 72" fill="#baffe6" opacity=".25" />
      </g>
      <g id="shadow">
        <ellipse cx="31" cy="52" rx="110" ry="116" fill="url(#shade)" />
        <circle cy="14" r="99" fill="url(#shade)" />
      </g>
    </defs>
    <path fill="url(#cloth)" d="M0 0H700V860H0Z" />
    <path
      filter="url(#nap)"
      opacity=".19"
      style="mix-blend-mode: overlay"
      d="M0 0H700V860H0Z"
    />
    <g fill="none" stroke="#bff6d9" opacity=".33">
      <circle v-for="i in 12" :key="i" cx="-225" cy="302" :r="385 + i * 9" />
      <circle
        v-for="i in 12"
        :key="'r' + i"
        cx="840"
        cy="780"
        :r="392 + i * 9"
      />
    </g>
    <g class="shot">
      <path
        d="M316 526 790 52"
        stroke="#f7edc6"
        stroke-width="2"
        opacity=".7"
        stroke-dasharray="9 12"
      />
      <g transform="translate(221 588) rotate(-45)">
        <path fill="url(#maple)" d="M-600-21 0-10V10L-600 21Z" />
        <path fill="#fffae3" d="M-30-11H0V11H-30Z" />
        <rect x="-5" y="-11" width="6" height="22" fill="#426f8d" rx="2" />
      </g>
      <g transform="translate(199 334)">
        <use href="#shadow" />
        <circle r="92" fill="#f9f2d8" />
        <g transform="rotate(-26)">
          <path
            d="M-70-60H70A92 92 0 0 1 70 60H-70A92 92 0 0 1-70-60"
            fill="#ffb315"
          />
          <circle cx="4" cy="-5" r="41" fill="#fff8e7" />
          <text
            x="4"
            y="17"
            text-anchor="middle"
            font-family="Arial,sans-serif"
            font-size="64"
            font-weight="bold"
            fill="#161c1a"
          >
            9
          </text>
        </g>
        <use href="#polish" />
      </g>
      <g transform="translate(490 307)">
        <use href="#shadow" />
        <circle r="92" fill="#101318" />
        <g transform="rotate(21)">
          <circle cx="10" cy="-13" r="42" fill="#fff9e9" />
          <text
            x="10"
            y="10"
            font-family="Arial,sans-serif"
            font-weight="bold"
            font-size="66"
            text-anchor="middle"
            fill="#101316"
          >
            8
          </text>
        </g>
        <use href="#polish" />
      </g>
      <g transform="translate(309 500)">
        <use href="#shadow" />
        <circle r="92" fill="#fff9e7" />
        <use href="#polish" />
      </g>
    </g>
  </svg>
</template>

<style scoped>
@media (max-width: 780px) {
  .shot {
    transform: translate(72px, 155px) scale(0.79);
  }
}
</style>
