<script setup lang="ts">
import ReservationAvailability from './ReservationAvailability.vue'
import {
  calendarDay,
  outsideHours,
  bookingList,
  type BookingCommand,
  type CalendarDay,
  type Branch,
  type BookingList,
} from '@rackluno/shared'
import { ApiError, useAccess } from '../stores/access'
import {
  calendarHours,
  dayStart,
  manilaDay,
  manilaTime,
  moveDay,
  slotLength,
  slotParts,
  type Part,
} from '../utils/calendar'
const props = defineProps<{ branch: Branch; customer: boolean }>()
const access = useAccess()
const availability = ref<InstanceType<typeof ReservationAvailability>>()
const path =
  '/businesses/' +
  props.branch.businessId +
  '/branches/' +
  props.branch.id +
  '/bookings'
const now = ref(Date.now())
const date = ref(manilaDay(now.value))
const today = computed(() => manilaDay(now.value))
const periodAt = (ms: number) =>
  Math.floor((ms - dayStart(manilaDay(ms))) / (12 * slotLength))
const period = ref(periodAt(now.value))
const day = shallowRef<CalendarDay>()
const loading = ref(false)
const error = ref('')
const notice = ref('')
const filter = ref('')
const dialog = ref<HTMLDialogElement>()
const selection = ref<CalendarDay['tables'][number]>()
const customers = ref<BookingList['customers']>([])
const customerId = ref('')
const start = ref('')
const end = ref('')
const saving = ref(false)
const problem = ref('')
const schedule = ref<HTMLDivElement>()
const format = new Intl.DateTimeFormat('en-PH', {
  timeZone: 'Asia/Manila',
  weekday: 'short',
})
const clock = (ms: number) => manilaTime(ms).slice(11)
const startLimit = '2000-01-01',
  endLimit = '2099-12-31'
const valid = (d: string) => d >= startLimit && d <= endLimit
const week = computed(() => {
  const monday = moveDay(
    date.value,
    -((new Date(date.value).getUTCDay() + 6) % 7),
  )
  return Array.from({ length: 7 }, (_, i) => moveDay(monday, i))
})
const tables = computed(
  () =>
    day.value?.tables.filter((t) => !filter.value || filter.value === t.id) ??
    [],
)
const ranges = computed(() => {
  const reservations = tables.value.flatMap((t) => t.reservations)
  return ['00–06', '06–12', '12–18', '18–24'].map((label, i) => {
    const from = dayStart(date.value) + i * 12 * slotLength
    const to = from + 12 * slotLength
    const count = reservations.filter(
      (r) => Date.parse(r.startsAt) < to && Date.parse(r.endsAt) > from,
    ).length
    return { label, count }
  })
})
const openings = computed(() =>
  calendarHours(day.value?.operatingHours ?? null, date.value),
)
const rows = computed(() =>
  Array.from({ length: 12 }, (_, i) => {
    const at = dayStart(date.value) + (12 * period.value + i) * slotLength
    return {
      at,
      current: at <= now.value && now.value < at + slotLength,
      slots: tables.value.map((t) => ({
        table: t,
        parts: slotParts(t, at, now.value, openings.value.ranges),
      })),
    }
  }),
)
function chooseDate(d: string) {
  if (!valid(d)) return
  date.value = d
  notice.value = ''
}
function changeDate(event: Event) {
  const input = event.target as HTMLInputElement
  if (!input.value || !input.validity.valid) {
    input.value = date.value
    return
  }
  chooseDate(input.value)
}
function goToday() {
  chooseDate(today.value)
  period.value = periodAt(now.value)
}
let generation = 0
let received = 0
let timer: number
async function load() {
  const id = ++generation
  loading.value = true
  error.value = ''
  try {
    const result = calendarDay.parse(
      await access.floorRequest(path + '/calendar?date=' + date.value),
    )
    if (id !== generation) return
    received = performance.now()
    now.value = result.serverTime
    day.value = result
    if (!result.tables.some((t) => t.id === filter.value)) filter.value = ''
  } catch {
    if (id !== generation) return
    day.value = undefined
    error.value =
      'Could not load the calendar. Check your connection and branch access, then refresh.'
  } finally {
    if (id === generation) loading.value = false
  }
}
watch(date, () => {
  day.value = undefined
  void load()
})
watch([filter, period, date], () => {
  schedule.value?.scrollTo(0, 0)
})
function resumeCalendar() {
  if (!document.hidden && !loading.value && !saving.value) void load()
}
onMounted(() => {
  window.addEventListener('focus', resumeCalendar)
  window.addEventListener('online', resumeCalendar)
  void load()
  timer = window.setInterval(() => {
    if (!day.value) return
    now.value = day.value.serverTime + performance.now() - received
    if (
      performance.now() - received >= 30000 &&
      !document.hidden &&
      !loading.value &&
      !saving.value
    )
      void load()
  }, 5000)
})
onUnmounted(() => {
  generation++
  window.removeEventListener('focus', resumeCalendar)
  window.removeEventListener('online', resumeCalendar)
  window.clearInterval(timer)
})
async function select(table: CalendarDay['tables'][number], part: Part) {
  selection.value = table
  notice.value = problem.value = customerId.value = ''
  start.value = manilaTime(part.start)
  end.value = manilaTime(part.end)
  dialog.value?.showModal()
  if (props.customer) return
  saving.value = true
  customers.value = []
  try {
    customers.value = bookingList.parse(
      await access.floorRequest(path),
    ).customers
    if (!customers.value.length)
      problem.value = 'An owner can create customer accounts in Users.'
  } catch {
    problem.value = 'Could not load customers. Close and try again.'
  } finally {
    saving.value = false
  }
}
async function chooseAlternative(id: string) {
  if (!day.value?.tables.some((t) => t.id === id)) await load()
  const table = day.value?.tables.find((t) => t.id === id)
  if (!table) {
    problem.value = 'This table is no longer available. Check again.'
    return
  }
  problem.value = ''
  selection.value = table
}
async function reserve() {
  if (!selection.value || saving.value) return
  const from = new Date(start.value + '+08:00'),
    to = new Date(end.value + '+08:00')
  if (!(from.getTime() > now.value && to > from)) {
    problem.value = 'Choose a future start and a later end.'
    return
  }
  if (!availability.value?.ready) return
  const command: BookingCommand = {
    action: 'reserve',
    tableId: selection.value.id,
    startsAt: from.toISOString(),
    endsAt: to.toISOString(),
    ...(props.customer ? {} : { customerId: customerId.value }),
  }
  saving.value = true
  problem.value = ''
  try {
    await access.floorRequest(path, command)
    dialog.value?.close()
    if (filter.value) filter.value = selection.value.id
    period.value = periodAt(from.getTime())
    notice.value =
      selection.value.name +
      ' reserved for ' +
      localStamp(command.startsAt) +
      ' Manila.'
    await load()
  } catch (e) {
    availability.value?.refresh()
    problem.value =
      e instanceof ApiError && e.status === 422
        ? outsideHours
        : e instanceof ApiError && e.status === 409
          ? 'Availability changed. Review the updated options.'
          : 'Could not confirm this reservation. Check your bookings before retrying.'
    await load()
  } finally {
    saving.value = false
  }
}
</script>
<template>
  <section class="calendar">
    <div class="floor-head">
      <div>
        <h2>Table calendar</h2>
        <p>Manila time · Select an available slot to reserve it.</p>
        <p v-if="day" class="day-hours" aria-live="polite">
          {{ branch.name }} · {{ format.format(dayStart(date)) }} {{ date }} ·
          <strong>{{ openings.label }}</strong>
        </p>
      </div>
      <div class="controls">
        <button @click="goToday">Today</button>
        <input
          type="date"
          aria-label="Calendar date"
          :min="startLimit"
          :max="endLimit"
          :value="date"
          @change="changeDate"
        />
        <button
          class="reload"
          aria-label="Refresh calendar"
          title="Refresh calendar"
          :disabled="loading"
          @click="load()"
        >
          <UIcon name="i-lucide-refresh-cw" />
        </button>
      </div>
    </div>
    <div class="week">
      <button
        aria-label="Previous week"
        :disabled="!valid(moveDay(date, -7))"
        @click="chooseDate(moveDay(date, -7))"
      >
        <UIcon name="i-lucide-chevron-left" />
      </button>
      <button
        v-for="d in week"
        :key="d"
        :aria-label="d"
        :aria-pressed="date === d"
        :class="{ today: today === d }"
        :disabled="!valid(d)"
        @click="chooseDate(d)"
      >
        <small>{{ format.format(dayStart(d)) }}</small
        >{{ Number(d.slice(-2)) }}
      </button>
      <button
        aria-label="Next week"
        :disabled="!valid(moveDay(date, 7))"
        @click="chooseDate(moveDay(date, 7))"
      >
        <UIcon name="i-lucide-chevron-right" />
      </button>
    </div>
    <div class="floor-head">
      <div class="periods" role="group" aria-label="Time range">
        <button
          v-for="(range, i) in ranges"
          :key="range.label"
          :aria-pressed="period === i"
          @click="period = i"
        >
          {{ range.label }}
          <small v-if="day"
            >{{ range.count }}
            {{ range.count === 1 ? 'booking' : 'bookings' }}</small
          >
        </button>
      </div>
      <select
        v-if="day?.tables.length"
        v-model="filter"
        aria-label="Filter calendar by table"
      >
        <option value="">All tables</option>
        <option v-for="table in day.tables" :key="table.id" :value="table.id">
          {{ table.name }}
        </option>
      </select>
    </div>
    <p v-if="notice" role="status">{{ notice }}</p>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-if="loading && !day" role="status">Loading calendar…</p>
    <p v-else-if="day && !tables.length" class="empty">
      No tables at this branch yet.
    </p>
    <template v-else-if="tables.length">
      <div
        ref="schedule"
        class="schedule"
        tabindex="0"
        role="region"
        aria-label="Table availability"
      >
        <table :aria-label="'Table availability for ' + date">
          <thead>
            <tr>
              <th scope="col">Time</th>
              <th v-for="t in tables" :key="t.id" scope="col">
                {{ t.name }}<small>{{ t.category }}</small>
                <small v-if="t.walkIn" class="window"
                  >Walk-in · {{ clock(Date.parse(t.walkIn.startsAt)) }} –
                  {{
                    t.walkIn.endsAt
                      ? clock(Date.parse(t.walkIn.endsAt))
                      : 'Open'
                  }}</small
                >
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in rows" :key="row.at">
              <th scope="row" :class="{ current: row.current }">
                {{ clock(row.at) }}<small v-if="row.current">Now</small>
              </th>
              <td v-for="slot in row.slots" :key="slot.table.id">
                <div
                  v-if="slot.parts.length > 1"
                  class="proportions"
                  aria-hidden="true"
                >
                  <span
                    v-for="part in slot.parts"
                    :key="part.start"
                    :data-state="part.label"
                    :style="{
                      left: (100 * (part.start - row.at)) / slotLength + '%',
                      width: (100 * (part.end - part.start)) / slotLength + '%',
                    }"
                  />
                </div>
                <template v-for="part in slot.parts" :key="part.start">
                  <button
                    v-if="part.label === 'Available'"
                    :aria-label="
                      'Reserve ' +
                      slot.table.name +
                      ' ' +
                      clock(part.start) +
                      ' to ' +
                      clock(part.end)
                    "
                    @click="select(slot.table, part)"
                  >
                    <UIcon name="i-lucide-plus" />{{
                      part.start === row.at && part.end === row.at + slotLength
                        ? 'Available'
                        : clock(part.start) + '–' + clock(part.end)
                    }}
                  </button>
                  <div v-else class="block" :data-state="part.label">
                    {{ part.label
                    }}<small
                      v-if="
                        slot.parts.length > 1 ||
                        part.start !== row.at ||
                        part.end !== row.at + slotLength
                      "
                      >{{ clock(part.start) }}–{{ clock(part.end) }}</small
                    >
                  </div>
                </template>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="note">
        Each row covers 30 minutes. You can adjust the times before confirming.
        Open-time walk-ins block availability until stopped or given an end
        time.
      </p>
    </template>
    <dialog
      ref="dialog"
      aria-labelledby="reservation-title"
      @close="selection = undefined"
      @cancel="saving && $event.preventDefault()"
    >
      <form @submit.prevent="reserve">
        <div class="floor-head">
          <h3 id="reservation-title">Reserve {{ selection?.name }}</h3>
          <button
            type="button"
            aria-label="Close reservation"
            :disabled="saving"
            @click="dialog?.close()"
          >
            <UIcon name="i-lucide-x" />
          </button>
        </div>
        <label v-if="!customer"
          >Customer<select v-model="customerId" required>
            <option value="" disabled>Choose customer</option>
            <option v-for="c in customers" :key="c.userId" :value="c.userId">
              {{ c.email }}
            </option>
          </select></label
        >
        <label
          >Start (Manila)<input
            v-model="start"
            type="datetime-local"
            required
            :min="date + 'T00:00'"
            :max="date + 'T23:59'"
        /></label>
        <label
          >End (Manila)<input v-model="end" type="datetime-local" required
        /></label>
        <ReservationAvailability
          v-if="selection"
          ref="availability"
          :path="path"
          :table-id="selection.id"
          :start="start"
          :end="end"
          :now="now"
          @choose="chooseAlternative"
        />
        <p v-if="problem" role="alert">{{ problem }}</p>
        <button
          class="primary"
          :disabled="
            saving || !availability?.ready || (!customer && !customerId)
          "
        >
          {{ saving ? 'Working…' : 'Reserve table' }}
        </button>
      </form>
    </dialog>
  </section>
</template>
<style scoped>
.calendar {
  display: grid;
  gap: var(--gap);
  min-width: 0;
  grid-template-columns: minmax(0, 1fr);
}
h2 {
  font-size: clamp(1.7rem, 2.6vw, 2rem);
  margin-bottom: 0.25rem;
}
.controls,
.periods {
  display: flex;
  gap: 0.5rem;
  align-items: center;
  min-width: 0;
}
.controls input,
.calendar > .floor-head select {
  width: auto;
  max-width: min(100%, 18rem);
}
.reload {
  padding: 0.7rem;
}
.week,
.schedule,
dialog {
  background: var(--surface);
  box-shadow: var(--shadow);
  border: 1px solid var(--edge);
  border-radius: var(--radius);
}
.week {
  display: grid;
  grid-template-columns: 3rem repeat(7, minmax(0, 1fr)) 3rem;
  align-items: center;
  gap: 0.4rem;
  padding: 0.55rem;
}
.week button {
  border-color: transparent;
  flex-direction: column;
  gap: 0;
  font-size: 1.12rem;
  padding: 0.4rem;
}
.week small {
  font-size: 0.78rem;
  font-weight: 550;
}
.week .today {
  border-color: var(--accent);
}
.week button[aria-pressed='true'] {
  background: var(--accent);
  color: var(--on-accent);
}
.periods button small {
  font-size: 0.72rem;
  font-weight: 500;
}
.periods button {
  flex-direction: column;
  gap: 0;
  min-width: 6.5rem;
  font-variant-numeric: tabular-nums;
}
.periods button[aria-pressed='true'] {
  background: var(--tint);
  color: var(--accent);
  border-color: var(--accent);
}
.schedule {
  overflow: auto;
  max-height: 68dvh;
  scroll-padding: 5rem 0 0 5rem;
}
table {
  width: 100%;
  text-align: center;
  border-collapse: separate;
  border-spacing: 0;
  font-size: 0.9rem;
}
th {
  background: var(--surface);
  position: sticky;
  z-index: 1;
  overflow-wrap: anywhere;
}
th,
td {
  border-bottom: 1px solid var(--edge);
  border-right: 1px solid var(--edge);
}
thead th {
  top: 0;
  padding: 0.7rem 0.45rem;
  min-width: 9rem;
  max-width: 16rem;
}
th:first-child {
  left: 0;
  min-width: 4.6rem;
  width: 4.6rem;
  font-variant-numeric: tabular-nums;
  color: var(--muted);
}
thead th:first-child {
  z-index: 2;
}
th.current {
  color: var(--accent);
  background: var(--tint);
}
th small,
.block small {
  display: block;
  font-weight: 500;
}
thead small {
  color: var(--muted);
}
td {
  padding: 0.2rem;
  background: var(--surface);
}
td button,
.block {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  border-radius: 0.5rem;
  font-size: 0.82rem;
  gap: 0.25rem;
  font-weight: 600;
  padding: 0.3rem;
}
td button {
  color: var(--accent);
  background: color-mix(in srgb, var(--accent) 6%, var(--surface));
  border: 1px solid transparent;
}
td button .iconify {
  width: 1rem;
}
td button:focus-visible {
  outline-offset: -3px;
}
.block {
  flex-direction: column;
  color: var(--muted);
  background: var(--paper);
}
.window {
  color: var(--amber);
  font-weight: 650;
}
.proportions {
  height: 0.45rem;
  border-radius: 1rem;
  overflow: hidden;
  background: var(--edge);
  position: relative;
}
.proportions span {
  position: absolute;
  inset-block: 0;
  background: var(--muted);
}
.proportions [data-state='Walk-in'],
.proportions [data-state='In use'] {
  background: var(--amber);
}
.proportions [data-state='Reserved'],
.proportions [data-state='Checked in'] {
  background: var(--blue);
}
.proportions [data-state='Available'] {
  background: var(--accent);
}
.block[data-state='Reserved'] {
  color: var(--blue);
  background: color-mix(in srgb, var(--blue) 13%, var(--surface));
}
.block:is(
  [data-state='Checked in'],
  [data-state='In use'],
  [data-state='Walk-in']
) {
  color: var(--amber);
  background: color-mix(in srgb, var(--amber) 13%, var(--surface));
}
.block[data-state='Closed'] {
  color: var(--muted);
  background: var(--paper);
}
.block[data-state='Maintenance'] {
  color: var(--red);
  background: color-mix(in srgb, var(--red) 9%, var(--surface));
}
td > * + * {
  margin-top: 0.2rem;
}
.note {
  font-size: 0.86rem;
}
dialog {
  margin: auto;
  width: min(94%, 27rem);
  color: var(--ink);
  max-height: 92dvh;
  overflow: auto;
}
dialog::backdrop {
  background: #061e238c;
  backdrop-filter: blur(5px);
}
h3 {
  font-size: 1.25rem;
}
@media (max-width: 680px) {
  .week {
    grid-template-columns: repeat(9, minmax(0, 1fr));
    padding: 0.24rem;
    gap: 0.05rem;
  }
  .week button {
    padding: 0.2rem;
    font-size: 0.96rem;
  }
  .week small {
    font-size: 0.66rem;
  }
  .periods,
  .controls {
    width: 100%;
  }
  .periods button {
    min-width: 0;
    flex: 1;
    padding: 0.45rem 0.2rem;
    font-size: 0.81rem;
  }
  .controls input {
    flex: 1;
    width: 0;
  }
  .calendar > .floor-head select {
    width: 100%;
    max-width: 100%;
  }
}
</style>
