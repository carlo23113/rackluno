<script setup lang="ts">
import { displaySnapshot, id, type DisplaySnapshot } from '@rackluno/shared'
import { displayClock } from '../utils/displayClock'
defineOptions({ name: 'PublicTableDisplay' })
useHead({
  title: 'Table availability · RackLuno',
  meta: [
    { name: 'robots', content: 'noindex,nofollow' },
    { name: 'referrer', content: 'no-referrer' },
  ],
})
const api = useRuntimeConfig().public.api
const theme = useColorMode()
const data = shallowRef<DisplaySnapshot>()
const message = ref('Connecting to the floor…')
const now = ref(Date.now())
const received = ref(0)
const full = ref(false)
const fullscreenError = ref(false)
const width = ref(window.innerWidth)
const height = ref(window.innerHeight)
const page = ref(0)
let next: ReturnType<typeof setTimeout>
let ticker: ReturnType<typeof setInterval>
let rotation: ReturnType<typeof setInterval>
let pending: AbortController | undefined
const format = new Intl.DateTimeFormat('en-PH', {
  timeZone: 'Asia/Manila',
  hour: 'numeric',
  minute: '2-digit',
})
const delta = computed(() => Math.max(0, now.value - received.value))
const tables = computed(() => {
  const snapshot = data.value
  return snapshot
    ? snapshot.tables.map((t) =>
        displayClock(t, snapshot.serverTime, delta.value),
      )
    : []
})
const available = computed(
  () => tables.value.filter((t) => t.status === 'Available').length,
)
const columns = computed(() =>
  Math.max(1, Math.min(4, Math.floor(width.value / 340))),
)
const rows = computed(() =>
  Math.max(1, Math.min(4, Math.floor((height.value - 230) / 190))),
)
const size = computed(() => columns.value * rows.value)
const pages = computed(() =>
  Math.max(1, Math.ceil(tables.value.length / size.value)),
)
watch([size, pages], () => {
  page.value = 0
})
const visible = computed(() =>
  tables.value.slice(page.value * size.value, (page.value + 1) * size.value),
)
const layout = computed(() => {
  const count = Math.min(tables.value.length, size.value)
  const cols = Math.min(
    columns.value,
    Math.max(
      1,
      Math.ceil(count / Math.min(rows.value, Math.ceil(count / columns.value))),
    ),
  )
  return {
    gridTemplateColumns: 'repeat(' + cols + ', minmax(0,1fr))',
    gridTemplateRows: 'repeat(' + Math.ceil(count / cols) + ',minmax(0,1fr))',
  }
})
function stop() {
  clearTimeout(next)
  pending?.abort()
  pending = undefined
}
async function refresh() {
  stop()
  const key = location.hash.slice(1)
  if (!id.safeParse(key).success) {
    data.value = undefined
    message.value = 'Open the display link supplied by the shop.'
    return
  }
  const request = new AbortController()
  pending = request
  const timeout = setTimeout(() => request.abort(), 6000)
  try {
    const response = await fetch(api + '/display', {
      credentials: 'omit',
      cache: 'no-store',
      headers: { 'X-Display-Key': key },
      signal: request.signal,
    })
    if (pending !== request) return
    if (response.status === 404) {
      data.value = undefined
      message.value = 'Display unavailable. Ask the shop for the current link.'
      return
    }
    if (!response.ok) throw new Error()
    const snapshot = displaySnapshot.parse(await response.json())
    if (pending !== request) return
    data.value = snapshot
    now.value = received.value = Date.now()
    message.value = ''
  } catch {
    if (pending !== request) return
    data.value = undefined
    message.value = 'Connection lost. Reconnecting…'
  } finally {
    clearTimeout(timeout)
    if (pending === request) {
      pending = undefined
      next = setTimeout(refresh, 5000)
    }
  }
}
function restart() {
  data.value = undefined
  message.value = 'Connecting to the floor…'
  page.value = 0
  void refresh()
}
function resize() {
  width.value = innerWidth
  height.value = innerHeight
  full.value = !!document.fullscreenElement
}
function visibility() {
  if (!document.hidden) restart()
}
async function toggleFull() {
  fullscreenError.value = false
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await document.documentElement.requestFullscreen()
  } catch {
    fullscreenError.value = true
  }
}
onMounted(() => {
  void refresh()
  ticker = setInterval(() => {
    now.value = Date.now()
    if (data.value && delta.value > 12000) restart()
  }, 1000)
  rotation = setInterval(() => {
    page.value = (page.value + 1) % pages.value
  }, 12000)
  window.addEventListener('resize', resize)
  window.addEventListener('online', restart)
  window.addEventListener('hashchange', restart)
  document.addEventListener('visibilitychange', visibility)
  document.addEventListener('fullscreenchange', resize)
})
onUnmounted(() => {
  stop()
  clearInterval(ticker)
  clearInterval(rotation)
  window.removeEventListener('resize', resize)
  window.removeEventListener('online', restart)
  window.removeEventListener('hashchange', restart)
  document.removeEventListener('visibilitychange', visibility)
  document.removeEventListener('fullscreenchange', resize)
})
</script>
<template>
  <main class="board">
    <div class="mast">
      <div>
        <span class="kicker">{{ data?.business || 'RackLuno' }}</span>
        <h1>{{ data?.branch || 'Table availability' }}</h1>
      </div>
      <div class="screen-tools">
        <time v-if="data">{{ format.format(data.serverTime + delta) }}</time>
        <button
          aria-label="Toggle display theme"
          @click="theme.preference = theme.value === 'dark' ? 'light' : 'dark'"
        >
          <UIcon
            :name="theme.value === 'dark' ? 'i-lucide-sun' : 'i-lucide-moon'"
          />
        </button>
        <button
          :aria-label="full ? 'Exit full screen' : 'Full screen'"
          @click="toggleFull"
        >
          <UIcon :name="full ? 'i-lucide-minimize' : 'i-lucide-maximize'" />
        </button>
      </div>
    </div>
    <p v-if="fullscreenError" role="alert">
      Use your browser’s full-screen option.
    </p>
    <template v-if="data && tables.length">
      <div class="summary">
        <span
          ><b>{{ available }}</b> of {{ tables.length }} available</span
        ><span class="live">Live floor</span>
      </div>
      <section
        aria-label="Table availability"
        class="board-grid"
        :style="layout"
      >
        <article v-for="t in visible" :key="t.name" :data-status="t.status">
          <div class="title">
            <span>{{ t.room }}</span
            ><strong>{{ t.status }}</strong>
          </div>
          <h2>{{ t.name }}</h2>
          <div v-if="t.activeMs !== null" class="times">
            <div>
              <small>Time played</small><b>{{ elapsed(t.activeMs) }}</b>
            </div>
            <div
              v-if="t.remaining !== null"
              :class="{ urgent: t.remaining <= 300000 }"
            >
              <small>{{ t.remaining <= 0 ? 'Overtime' : 'Time left' }}</small
              ><b>{{
                elapsed(Math.ceil(Math.abs(t.remaining) / 1000) * 1000)
              }}</b>
            </div>
            <div v-else-if="t.status !== 'Finishing'">
              <small>Session</small><b>Open time</b>
            </div>
          </div>
          <div v-else class="idle">
            <TableArt :playing="false" /><span>{{
              t.status === 'Available'
                ? 'Ready to play'
                : t.status === 'Reserved'
                  ? 'Held for booking'
                  : t.status === 'Closed'
                    ? 'Outside operating hours'
                    : 'Out of service'
            }}</span>
          </div>
        </article>
      </section>
    </template>
    <div class="waiting" v-else>
      <UIcon name="i-lucide-monitor" />
      <p role="status">{{ message || 'No tables to show yet.' }}</p>
      <button v-if="message" @click="restart">Retry</button>
    </div>
    <div class="foot">
      <AppLogo /><span v-if="pages > 1">Page {{ page + 1 }} / {{ pages }}</span
      ><span>Manila time</span>
    </div>
  </main>
</template>
<style scoped>
.board {
  height: 100dvh;
  min-height: 27rem;
  display: flex;
  flex-direction: column;
  gap: clamp(0.7rem, 1.7vh, 1.5rem);
  padding: clamp(1rem, 2.4vw, 3.5rem);
  background:
    radial-gradient(ellipse at 100% 0, var(--tint), transparent 55%),
    var(--paper);
  font-variant-numeric: tabular-nums;
}
.mast,
.screen-tools,
.title,
.times,
.summary,
.foot,
.idle,
.live {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.65rem;
}
.mast > div:first-child,
.title > span,
h2,
.kicker {
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.kicker {
  display: block;
  font-size: clamp(0.8rem, 1.2vw, 1.35rem);
}
h1,
time {
  font-size: clamp(1.35rem, 2.45vw, 3.5rem);
  font-weight: 750;
  line-height: 1.2;
  letter-spacing: -0.035em;
}
time {
  white-space: nowrap;
  margin-right: 1vw;
}
.screen-tools button {
  min-width: 46px;
  padding: 0.5rem;
}
.summary {
  background: var(--club);
  border-radius: var(--radius);
  padding: 0.6rem 1.3rem;
  color: white;
  font-size: clamp(1rem, 1.6vw, 2rem);
  font-weight: 600;
}
.summary b {
  font-size: 1.25em;
  color: var(--rail-active);
}
.live {
  font-size: 0.82em;
}
.live:before {
  content: '';
  width: 0.55em;
  aspect-ratio: 1;
  background: var(--rail-active);
  border-radius: 50%;
}
.board-grid {
  flex: 1;
  display: grid;
  min-height: 0;
  gap: clamp(0.7rem, 1.3vw, 1.7rem);
}
article {
  --tone: var(--muted);
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  background: var(--surface);
  border: 1px solid var(--edge);
  border-top: 5px solid var(--tone);
  box-shadow: var(--shadow);
  border-radius: var(--radius);
  padding: clamp(0.65rem, 1.6vh, 1.65rem) clamp(0.9rem, 1.5vw, 2rem);
  min-width: 0;
  container-type: inline-size;
}
[data-status='Available'] {
  --tone: var(--accent);
}
[data-status='Playing'] {
  --tone: var(--blue);
}
[data-status='Paused'],
[data-status='Reserved'] {
  --tone: var(--amber);
}
[data-status='Overtime'],
.urgent {
  --tone: var(--red);
  color: var(--red);
}
.title,
.foot,
small,
.idle {
  color: var(--muted);
  font-weight: 550;
  font-size: clamp(0.86rem, 1.16vw, 1.45rem);
}
.title strong {
  color: var(--tone);
  background: color-mix(in srgb, var(--tone) 10%, transparent);
  border-radius: 2rem;
  padding: 0.16em 0.75em;
  white-space: nowrap;
}
h2 {
  font-size: clamp(1.45rem, min(10cqw, 4.4vh), 4rem);
  letter-spacing: -0.04em;
  font-weight: 800;
  line-height: 1.22;
  color: var(--ink);
}
.times,
.idle {
  border-top: 1px solid var(--edge);
  padding-top: 0.55vh;
  min-height: clamp(3.5rem, 7vh, 6.5rem);
}
.times b {
  display: block;
  font-size: clamp(1.1rem, min(7.6cqw, 3.5vh), 3.4rem);
  line-height: 1.16;
  letter-spacing: -0.03em;
}
.idle {
  color: var(--tone);
  font-weight: 700;
  font-size: clamp(1rem, 1.45vw, 2rem);
}
.idle .table-art {
  height: clamp(3rem, 6.8vh, 6.5rem);
  width: auto;
  color: #13916c;
}
article:not([data-status='Available']) .table-art {
  filter: grayscale(1);
  opacity: 0.65;
}
.waiting {
  flex: 1;
  display: grid;
  place-content: center;
  justify-items: center;
  text-align: center;
  gap: 1rem;
  font-size: 1.5rem;
}
.waiting .iconify {
  font-size: 3rem;
  color: var(--accent);
}
.foot :deep(.wordmark) {
  font-size: 1.1rem;
}
@media (max-width: 620px) {
  .screen-tools time {
    display: none;
  }
  .summary {
    padding: 0.6rem 0.8rem;
  }
  .foot {
    font-size: 0.8rem;
  }
  .foot :deep(.wordmark) {
    font-size: 1rem;
  }
}
</style>
