<script setup lang="ts">
import { auditPage, type AuditPage } from '@rackluno/shared'
import { ApiError, useAccess } from '../stores/access'

const props = defineProps<{
  businessId?: string
  locations: { id: string; name: string }[]
  globalAccess: boolean
}>()
const access = useAccess()
const path = props.businessId
  ? '/businesses/' + props.businessId + '/audit'
  : '/platform/audit'
const empty = { scope: '', from: '', to: '', actor: '', action: '', search: '' }
const filters = reactive({ ...empty })
const applied = ref({ ...empty })
const changed = computed(() =>
  Object.keys(empty).some(
    (k) =>
      filters[k as keyof typeof empty] !==
      applied.value[k as keyof typeof empty],
  ),
)
const events = shallowRef<AuditPage>()
const busy = ref(false)
const error = ref('')
const heading = ref<HTMLElement>()
type Cursor = { before: string; beforeId: string }
const pages = ref<Cursor[]>([])
const time = new Intl.DateTimeFormat('en-PH', {
  timeZone: 'Asia/Manila',
  dateStyle: 'medium',
  timeStyle: 'medium',
})
function title(action: string) {
  const code = action.split(' {')[0]!
  if (!/^[A-Z_]+$/.test(code)) return action
  return code
    .split('_')
    .map((word) =>
      word === 'POS' ? word : word[0] + word.slice(1).toLowerCase(),
    )
    .join(' ')
}
async function load(cursors: Cursor[] = [], focus = false) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  const params = new URLSearchParams(cursors.at(-1))
  for (const [key, value] of Object.entries(applied.value)) {
    if (value.trim()) params.set(key, value.trim())
  }
  try {
    events.value = auditPage.parse(
      await access.floorRequest(path + '?' + params),
    )
    pages.value = cursors
    if (focus) {
      await nextTick()
      heading.value?.focus()
    }
  } catch (e) {
    events.value = undefined
    error.value =
      e instanceof ApiError && [402, 403].includes(e.status)
        ? 'Audit access unavailable. Refresh permissions.'
        : 'Could not load the audit log. Check your connection and retry.'
  } finally {
    busy.value = false
  }
}
function apply(reset = false) {
  if (reset) Object.assign(filters, empty)
  applied.value = { ...filters }
  void load()
}
function older() {
  const last = events.value?.events.at(-1)
  if (last)
    void load([...pages.value, { before: last.at, beforeId: last.id }], true)
}
function reconnect() {
  void load(pages.value)
}
onMounted(() => {
  void load()
  window.addEventListener('online', reconnect)
})
onUnmounted(() => window.removeEventListener('online', reconnect))
</script>

<template>
  <section class="audit" aria-label="Audit log" :aria-busy="busy">
    <div class="floor-head">
      <div>
        <h2 v-if="businessId">Audit log</h2>
        <p>
          {{
            businessId
              ? globalAccess
                ? 'Business and branch activity'
                : 'Activity at your assigned branches'
              : 'Platform activity'
          }}
          · Manila time
        </p>
      </div>
      <button :disabled="busy" @click="load()">
        <UIcon name="i-lucide-refresh-cw" />Refresh log
      </button>
    </div>
    <form @submit.prevent="apply()">
      <fieldset :disabled="busy">
        <label
          >{{ businessId ? 'Branch' : 'Tenant' }}
          <select v-model="filters.scope">
            <option value="">
              {{ globalAccess ? 'All activity' : 'All assigned branches' }}
            </option>
            <option v-if="globalAccess" value="global">
              {{ businessId ? 'Business-wide only' : 'Platform-wide only' }}
            </option>
            <option v-for="item in locations" :key="item.id" :value="item.id">
              {{ item.name }}
            </option>
          </select>
        </label>
        <label
          >From<input
            v-model="filters.from"
            type="date"
            min="2000-01-01"
            :max="filters.to || '2099-12-31'"
        /></label>
        <label
          >Through<input
            v-model="filters.to"
            type="date"
            :min="filters.from || '2000-01-01'"
            max="2099-12-31"
        /></label>
        <label
          >Actor email<input
            v-model="filters.actor"
            type="search"
            maxlength="160"
            placeholder="Name or email fragment"
        /></label>
        <label
          >Action<input
            v-model="filters.action"
            type="search"
            maxlength="160"
            :placeholder="businessId ? 'Refund, transfer…' : 'Invoice, plan…'"
        /></label>
        <label
          >Reason or ID<input
            v-model="filters.search"
            type="search"
            maxlength="160"
            placeholder="Search activity"
        /></label>
        <div class="buttons">
          <button type="button" @click="apply(true)">Clear filters</button>
          <button class="primary">
            <UIcon name="i-lucide-list-filter" />Apply filters
          </button>
        </div>
      </fieldset>
    </form>
    <div v-if="error" role="alert" class="buttons">
      {{ error }}<button @click="load()">Retry</button>
    </div>
    <p ref="heading" tabindex="-1" role="status">
      <template v-if="busy">Loading activity…</template>
      <template v-else-if="changed"
        >Apply filters to update the results.</template
      >
      <template v-else-if="events?.events.length"
        >Page {{ pages.length + 1 }} · {{ events.events.length }}
        {{ events.events.length === 1 ? 'event' : 'events' }} · Newest
        first</template
      >
      <template v-else-if="events"
        >No matching activity. Try a different date or clear the
        filters.</template
      >
    </p>
    <div v-if="events?.events.length" class="entries">
      <details v-for="event in events.events" :key="event.id">
        <summary>
          <div>
            <div class="meta">
              <strong>{{ title(event.action) }}</strong
              ><span>{{ event.scope }}</span>
            </div>
            <p>{{ event.reason }}</p>
            <div class="meta">
              {{ event.actor
              }}<time :datetime="event.at">{{
                time.format(new Date(event.at))
              }}</time>
            </div>
          </div>
          <UIcon name="i-lucide-chevron-down" />
        </summary>
        <dl>
          <dt>Recorded action</dt>
          <dd>{{ event.action }}</dd>
          <dt>Event ID</dt>
          <dd>{{ event.id }}</dd>
          <template v-if="event.targetId"
            ><dt>Target ID</dt>
            <dd>{{ event.targetId }}</dd></template
          >
          <dt>Recorded at (UTC)</dt>
          <dd>{{ event.at }}</dd>
        </dl>
      </details>
    </div>
    <div v-if="events && (pages.length || events.more)" class="buttons">
      <button
        :disabled="busy || changed || !pages.length"
        @click="load(pages.slice(0, -1), true)"
      >
        Newer events
      </button>
      <button :disabled="busy || changed || !events.more" @click="older">
        Older events
      </button>
    </div>
  </section>
</template>

<style scoped>
.audit,
.audit fieldset {
  display: grid;
  gap: var(--tile-gap);
  min-width: 0;
  grid-template-columns: minmax(0, 1fr);
  overflow-wrap: anywhere;
}
.audit h2 {
  font-size: clamp(1.7rem, 2.6vw, 2rem);
}
form,
.entries {
  background: var(--surface);
  border: 1px solid var(--edge);
  border-radius: var(--radius);
  box-shadow: var(--shadow);
}
form,
summary {
  padding: var(--gap);
}
.audit fieldset {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
label,
input,
select {
  min-width: 0;
  width: 100%;
}
.buttons,
.meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.6rem;
}
.buttons {
  grid-column: 1/-1;
  justify-content: flex-end;
}
.meta,
dt,
[role='status'] {
  font-size: 0.88rem;
  color: var(--muted);
}
.meta strong {
  font-size: 1rem;
  color: var(--ink);
}
.meta span {
  background: var(--tint);
  color: var(--accent);
  padding: 0.15rem 0.55rem;
  border-radius: var(--control-radius);
  font-weight: 650;
}
time {
  margin-left: auto;
}
details + details {
  border-top: 1px solid var(--edge);
}
summary {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 0.8rem;
  align-items: center;
  cursor: pointer;
}
summary::-webkit-details-marker {
  display: none;
}
summary:hover,
details[open] summary {
  background: var(--soft);
}
summary p {
  margin: 0.35rem 0;
}
summary .iconify {
  color: var(--accent);
}
details[open] .iconify {
  transform: rotate(180deg);
}
summary:focus-visible {
  outline: 3px solid var(--focus);
  outline-offset: -3px;
}
dl {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 0.55rem var(--gap);
  padding: var(--gap);
}
dd {
  font-size: 0.88rem;
  font-family: monospace;
}
@media (max-width: 960px) {
  .audit fieldset {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (max-width: 560px) {
  .audit fieldset,
  dl {
    grid-template-columns: minmax(0, 1fr);
  }
  time {
    margin-left: 0;
  }
  .meta {
    gap: 0.25rem 0.6rem;
  }
  .buttons button {
    flex: 1;
  }
}
</style>
