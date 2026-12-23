<script setup lang="ts">
import { closingQuery, dailyClosing, type DailyClosing } from '@rackluno/shared'
import ReportExports from './ReportExports.vue'
import { useAccess, ApiError } from '../stores/access'
const props = defineProps<{ businessId: string; initialBranch: string }>()
const access = useAccess()
const today = () =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Manila' }).format(
    new Date(),
  )
const date = ref(today())
const branch = ref(
  props.initialBranch || access.selected?.id || access.branches[0]?.id || '',
)
const result = shallowRef<DailyClosing>()
const busy = ref(false)
const error = ref('')
let revision = 0
async function load() {
  const current = ++revision
  error.value = ''
  result.value = undefined
  busy.value = false
  const query = closingQuery.safeParse({
    date: date.value,
    branchId: branch.value,
  })
  if (!query.success || date.value > today()) {
    error.value = 'Select a branch and a valid date through today.'
    return
  }
  busy.value = true
  try {
    const data = await access.floorRequest(
      '/businesses/' +
        props.businessId +
        '/reports/closing?' +
        new URLSearchParams(query.data),
    )
    if (current === revision) result.value = dailyClosing.parse(data)
  } catch (e) {
    if (current === revision)
      error.value =
        e instanceof ApiError && e.status === 403
          ? 'Branch access unavailable. Refresh permissions.'
          : 'Could not load the closing report. Check your connection and retry.'
  } finally {
    if (current === revision) busy.value = false
  }
}
function print() {
  window.print()
}
watch([date, branch], load)
watch(
  () => access.branches,
  (rows) => {
    if (!rows.some((row) => row.id === branch.value))
      branch.value = rows[0]?.id ?? ''
    else void load()
  },
)
onMounted(() => {
  void load()
  window.addEventListener('online', load)
})
onUnmounted(() => window.removeEventListener('online', load))
</script>
<template>
  <section
    class="closing"
    aria-label="Daily sales closing report"
    :aria-busy="busy"
  >
    <form @submit.prevent="load">
      <label
        >Closing branch<select v-model="branch" required>
          <option v-for="b in access.branches" :key="b.id" :value="b.id">
            {{ b.name }}
          </option>
        </select></label
      >
      <label
        >Closing date<input
          v-model="date"
          type="date"
          min="2000-01-01"
          :max="today()"
          required
      /></label>
      <button :disabled="busy">
        <UIcon name="i-lucide-refresh-cw" />Refresh closing
      </button>
      <button class="primary" type="button" :disabled="!result" @click="print">
        <UIcon name="i-lucide-printer" />Print report
      </button>
    </form>
    <p v-if="busy" role="status">Reconciling receipts and shifts…</p>
    <p v-if="error" role="alert">{{ error }}</p>
    <template v-if="result">
      <ReportExports :data="result" :business="access.membership?.name ?? ''" />
      <ClosingSheet :data="result" :business="access.membership?.name ?? ''" />
      <Teleport to="body"
        ><div class="closing-print">
          <ClosingSheet
            :data="result"
            :business="access.membership?.name ?? ''"
          /></div
      ></Teleport>
    </template>
  </section>
</template>
<style scoped>
.closing {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--gap);
}
form {
  display: flex;
  flex-wrap: wrap;
  align-items: end;
  gap: var(--tile-gap);
  padding: var(--gap);
  background: var(--surface);
  border: 1px solid var(--edge);
  border-radius: var(--radius);
}
label {
  flex: 1 1 12rem;
  min-width: 0;
}
button {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}
</style>
<style>
.closing-print {
  display: none;
}
@media print {
  body:has(> .closing-print) > :not(.closing-print) {
    display: none !important;
  }
  body:has(> .closing-print) {
    height: auto;
    overflow: visible;
    background: white;
  }
  .closing-print {
    display: block;
    color: black;
    --surface: white;
    --ink: black;
    --muted: black;
    --accent: black;
    --amber: black;
    --red: black;
    --edge: #aaa;
    --gap: 8pt;
    --tile-gap: 6pt;
    font-size: 10pt;
  }
  .closing-print .scroll {
    max-height: none;
    overflow: visible;
  }
  .closing-print :is(th, td) {
    padding: 4pt;
    white-space: normal;
    position: static;
  }
  .closing-print :is(tr, h3, .shift) {
    break-inside: avoid;
  }
  .closing-print h3 {
    break-after: avoid;
  }
}
</style>
