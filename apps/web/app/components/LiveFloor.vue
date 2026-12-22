<script setup lang="ts">
import {
  type Branch,
  type FloorTable,
  type FloorCommand,
  type Permission,
} from '@rackluno/shared'
import { itemTotal } from '@rackluno/billing'
import { useAccess } from '../stores/access'
const access = useAccess()
const pos = computed(() => access.enabled('POS'))
const timers = computed(() => access.enabled('TIMERS'))
const registerPanel = ref<{ open: (id?: string) => void }>()
function bill(id: string) {
  dialog.value?.close()
  registerPanel.value?.open(id)
}
const props = defineProps<{
  branch: Branch
  permissions: Permission[]
}>()
const router = useRouter()
const plan = ref(false)
const {
  now,
  closes,
  categories,
  tables,
  display,
  loaded,
  tableLimitReached,
  limitMessage,
  live,
  error,
  saving,
  execute,
  retry,
} = useFloor(props.branch)
const manage = computed(() => props.permissions.includes('TABLES'))
const orderOnly = computed(() => !props.permissions.includes('OPERATIONS'))
const dialog = ref<HTMLDialogElement>()
const selected = ref<FloorTable>()
const minutes = ref(0)
const packageName = ref('')
const current = computed(() =>
  tables.value.find((t) => t.id === selected.value?.id),
)
const nextBooking = computed(() => current.value?.reservation?.startsAt)
const extendFrom = computed(() =>
  current.value?.play?.plannedEnd
    ? Math.max(now.value, Date.parse(current.value.play.plannedEnd))
    : now.value,
)
function remaining(t: FloorTable) {
  return Math.max(0, Date.parse(t.play!.plannedEnd!) - now.value)
}
const mode = ref<
  | 'extend'
  | 'play'
  | 'configure'
  | 'add'
  | 'transfer'
  | 'stop'
  | 'externalSettlement'
>('play')
const afterClosing = computed(
  () =>
    closes.value === null ||
    (mode.value === 'extend' ? extendFrom.value : now.value) +
      minutes.value * 60000 >
      closes.value,
)
const name = ref('')
const category = ref('Standard')
const rate = ref('200.00')
const maintenance = ref(false)
const reason = ref('')
const destination = ref('')
const message = ref('')
function held(t: FloorTable) {
  return (
    t.reservation &&
    Date.parse(t.reservation.startsAt) <= now.value &&
    now.value < Date.parse(t.reservation.endsAt)
  )
}
const available = computed(() =>
  tables.value.filter((t) => !t.maintenance && !t.play && !held(t)),
)
const target = computed(() =>
  available.value.find((t) => t.id === destination.value),
)
const transferConflict = computed(() => {
  const play = current.value?.play
  const booking = target.value?.reservation
  if (!play || !booking) return false
  const until = play.walkIn ? play.plannedEnd : play.reservedUntil
  return (
    (play.walkIn && play.overtime) ||
    !until ||
    Date.parse(until) > Date.parse(booking.startsAt)
  )
})
const stale = computed(
  () =>
    selected.value &&
    (current.value?.version !== selected.value.version ||
      current.value?.play?.status !== selected.value.play?.status),
)
function status(t: FloorTable) {
  return t.maintenance
    ? 'Maintenance'
    : (t.play?.status ??
        (held(t) ? 'Reserved' : closes.value === null ? 'Closed' : 'Available'))
}
const query = ref('')
const room = ref('')
const rooms = computed(() =>
  [...new Set(tables.value.map((t) => t.room))].sort(),
)
watch(rooms, (next) => {
  if (!next.includes(room.value)) room.value = ''
})
const inPlay = computed(
  () =>
    tables.value.filter(
      (t) => t.play && t.play.status !== 'Awaiting settlement',
    ).length,
)
const utilization = computed(() =>
  tables.value.length
    ? Math.round((100 * inPlay.value) / tables.value.length)
    : 0,
)
const filter = ref('All')
const filters = computed(() =>
  [
    'All',
    'Available',
    'Playing',
    'Paused',
    'Awaiting settlement',
    'Reserved',
    'Closed',
    'Maintenance',
  ]
    .map((label) => ({
      label,
      count:
        label === 'All'
          ? tables.value.length
          : tables.value.filter((t) => status(t) === label).length,
    }))
    .filter(
      (f) =>
        f.count ||
        f.label === filter.value ||
        ['All', 'Available', 'Playing'].includes(f.label),
    ),
)
const filtered = computed(() =>
  tables.value.filter(
    (t) =>
      (filter.value === 'All' || status(t) === filter.value) &&
      (plan.value || !room.value || t.room === room.value) &&
      [t.name, t.category].some((text) =>
        text.toLowerCase().includes(query.value.trim().toLowerCase()),
      ),
  ),
)
function resetFilters() {
  room.value = ''
  query.value = ''
  filter.value = 'All'
}
function open(t?: FloorTable) {
  if (t?.play && orderOnly.value) {
    if (pos.value) bill(t.play.id)
    return
  }
  selected.value = t
  minutes.value = 0
  packageName.value = ''
  mode.value = t ? 'play' : 'add'
  name.value = reason.value = destination.value = message.value = ''
  category.value = 'Standard'
  rate.value = (
    (t?.hourly ??
      categories.value.find((c) => c.name === 'Standard')?.hourly ??
      20000) / 100
  ).toFixed(2)
  maintenance.value = t?.maintenance ?? false
  dialog.value?.showModal()
}
function choose(
  next: 'extend' | 'transfer' | 'stop' | 'configure' | 'externalSettlement',
) {
  mode.value = next
  minutes.value = next === 'extend' ? 30 : 0
  reason.value = message.value = ''
}
function applyDefault() {
  const preset = categories.value.find((c) => c.name === category.value)
  if (preset) rate.value = (preset.hourly / 100).toFixed(2)
}
async function submit(
  action: Exclude<
    FloorCommand['action'],
    'edit' | 'archive' | 'position' | 'category' | 'removeCategory'
  >,
) {
  const table = selected.value
  const hourly = Math.round(Number(rate.value) * 100)
  const why =
    reason.value.trim() ||
    (action === 'start'
      ? 'Start table play'
      : action === 'resume'
        ? 'Resume table play'
        : '')
  if (!why) {
    message.value = 'Enter a reason.'
    return
  }
  let cmd: FloorCommand
  if (action === 'add')
    cmd = {
      action,
      name: name.value,
      category: category.value,
      hourly,
      reason: why,
    }
  else {
    if (!table) return
    const details = { tableId: table.id, version: table.version, reason: why }
    if (action === 'configure')
      cmd = { ...details, action, hourly, maintenance: maintenance.value }
    else if (action === 'start')
      cmd = {
        ...details,
        action,
        minutes:
          packageName.value || minutes.value === 0 ? undefined : minutes.value,
        packageName: packageName.value || undefined,
      }
    else {
      if (!table.play) return
      const sessionId = table.play.id
      if (action === 'extend')
        cmd = { ...details, action, sessionId, minutes: minutes.value }
      else if (action === 'transfer') {
        if (!target.value) return
        cmd = {
          ...details,
          action,
          sessionId,
          destinationId: target.value.id,
          destinationVersion: target.value.version,
        }
      } else cmd = { ...details, action, sessionId }
    }
  }
  try {
    if (await execute(cmd)) dialog.value?.close()
  } catch (e) {
    message.value = (e as Error).message
  }
}
</script>
<template>
  <section class="floor" aria-label="Live floor">
    <div class="floor-head floor-tools">
      <div>
        <h2>Live floor</h2>
        <p role="status" class="connection" :class="{ online: live }">
          {{ live ? 'Connected' : loaded ? 'Reconnecting…' : 'Connecting…' }} ·
          {{ closes === null ? 0 : available.length }} of
          {{ tables.length }} available
        </p>
        <p v-if="loaded && closes === null" role="status">
          Closed · Existing sessions and bookings can continue.
        </p>
        <p v-else-if="loaded && closes !== null && Number.isFinite(closes)">
          Closes {{ localStamp(new Date(closes).toISOString()) }} · Manila
        </p>
      </div>
      <div class="commands">
        <button v-if="tables.length" @click="plan = !plan">
          <UIcon name="i-lucide-map" />{{ plan ? 'Table grid' : 'Floor plan' }}
        </button>
        <button
          v-if="manage"
          @click="router.push({ path: '/tables', force: true })"
        >
          <UIcon name="i-lucide-settings" />Manage tables
        </button>
        <button
          v-if="manage"
          :disabled="!live || tableLimitReached"
          :aria-describedby="tableLimitReached ? 'table-limit' : undefined"
          @click="open()"
        >
          <UIcon name="i-lucide-plus" /> Add table
        </button>
        <button
          v-if="!orderOnly && pos"
          class="primary"
          :disabled="!live"
          @click="registerPanel?.open()"
        >
          <UIcon name="i-lucide-receipt" /> Register
        </button>
      </div>
    </div>
    <p v-if="error" role="alert">{{ error }}</p>
    <button v-if="!live" @click="retry">Retry connection</button>
    <p
      v-if="manage && tableLimitReached"
      class="limit-note"
      id="table-limit"
      role="status"
    >
      <UIcon name="i-lucide-info" />
      {{ limitMessage }}
    </p>
    <p v-if="loaded && !tables.length && !error && !tableLimitReached">
      No tables yet.
      {{
        manage
          ? 'Add a table to open the floor.'
          : 'Ask a manager to add tables.'
      }}
    </p>
    <div v-if="tables.length" class="floor-overview">
      <div class="occupancy">
        <div class="usage-ring" :style="{ '--used': utilization + '%' }">
          <strong>{{ utilization }}%</strong>
        </div>
        <div>
          <strong>Table occupancy</strong
          ><span>{{ inPlay }} of {{ tables.length }} in play</span>
        </div>
      </div>
      <div class="filters-row" role="group" aria-label="Table status">
        <button
          v-for="f in filters"
          :key="f.label"
          :data-state="f.label"
          :aria-pressed="filter === f.label"
          @click="filter = f.label"
        >
          <span class="filter-label">{{ f.label }}</span>
          <strong>{{ f.count }}</strong>
        </button>
      </div>
    </div>
    <div v-if="tables.length" class="table-tools">
      <h3>
        {{ plan ? 'Floor layout' : 'Tables' }}
        <small>{{ filtered.length }}</small>
      </h3>
      <select
        v-if="!plan && rooms.length > 1"
        aria-label="Filter by room"
        v-model="room"
      >
        <option value="">All rooms</option>
        <option v-for="r in rooms" :key="r">{{ r }}</option>
      </select>
      <div class="field search">
        <UIcon name="i-lucide-search" /><input
          v-model="query"
          type="search"
          aria-label="Search tables"
          placeholder="Search tables"
        />
      </div>
    </div>
    <div class="empty" v-if="tables.length && !filtered.length">
      <p>No tables match these filters.</p>
      <button @click="resetFilters">Clear filters</button>
    </div>
    <FloorPlan
      v-if="plan && tables.length"
      :now="now"
      :tables="tables"
      :visible="filtered"
      :closed="closes === null"
      :live="live"
      :staff="orderOnly"
      @select="open"
    />
    <div v-else class="table-grid">
      <button
        v-for="t in filtered"
        :key="t.id"
        class="table-tile"
        :data-state="status(t)"
        :disabled="!live || (orderOnly && (!t.play || !pos))"
        @click="open(t)"
      >
        <span class="tile-head"
          ><strong>{{ t.name }}</strong
          ><span class="state">{{ status(t) }}</span></span
        >
        <span
          class="table-info"
          :class="{ premium: t.category.toLowerCase() === 'premium' }"
        >
          <TableArt :playing="!!t.play" />
          <span class="meta"
            >{{ t.category
            }}<strong
              >{{ php(t.play?.hourly ?? t.hourly) }} <small>/ hr</small></strong
            ></span
          >
        </span>
        <span
          v-if="t.play?.plannedEnd && t.play.status !== 'Awaiting settlement'"
          class="deadline"
          :class="{ urgent: remaining(t) <= 300000 }"
        >
          <span
            >{{ t.play.overtime ? 'Included until' : 'Ends' }}
            {{ playTime(Date.parse(t.play.plannedEnd)) }}</span
          >
          <span v-if="t.play.overtime && now >= Date.parse(t.play.plannedEnd)"
            >Overtime · Stop play when finished</span
          >
          <strong
            >{{ elapsed(Math.ceil(remaining(t) / 1000) * 1000) }} left</strong
          >
          <span v-if="remaining(t) <= 300000" role="alert"
            >Five minutes or less remaining</span
          >
        </span>
        <small v-if="t.reservation"
          >Reserved {{ localStamp(t.reservation.startsAt) }} –
          {{ localStamp(t.reservation.endsAt) }}</small
        >
        <small v-if="t.play?.discountPercent"
          >Member · {{ t.play.discountPercent }}% off play</small
        >
        <small v-if="t.play?.items.length"
          >Orders · {{ php(itemTotal(t.play.items)) }}</small
        >
        <span v-if="t.play" class="table-metrics"
          ><span
            ><small>Active time</small>{{ elapsed(display(t).activeMs) }}</span
          ><span
            ><small>{{
              t.play?.status === 'Awaiting settlement'
                ? 'Final fee'
                : 'Current fee'
            }}</small
            >{{ php(display(t).fee) }}</span
          ></span
        >
        <span v-else class="table-location"
          ><UIcon name="i-lucide-map-pin" />{{ t.room
          }}<UIcon v-if="!orderOnly" name="i-lucide-arrow-up-right"
        /></span>
      </button>
    </div>
    <CashierPos
      v-if="pos"
      ref="registerPanel"
      :branch="branch"
      :tables="tables"
      :live="live"
      :manage="permissions.includes('REGISTER_ADMIN')"
      :staff="orderOnly"
      :display="display"
      @refresh="retry"
    />
    <dialog ref="dialog" aria-labelledby="floor-title">
      <form @submit.prevent="mode !== 'play' && submit(mode)">
        <div class="floor-head">
          <h2 id="floor-title">{{ selected?.name ?? 'Add table' }}</h2>
          <button type="button" aria-label="Close" @click="dialog?.close()">
            <UIcon name="i-lucide-x" />
          </button>
        </div>
        <p v-if="selected">
          {{ status(selected) }} ·
          {{ php(selected.play?.hourly ?? selected.hourly) }} / hr
        </p>
        <p v-if="selected?.play?.overtime">
          Continues into overtime until stopped. Grace
          {{ selected.play.pricing.graceMinutes }} min, then
          {{
            php(selected.play.pricing.overtimeHourly || selected.play.hourly)
          }}/hr.
        </p>
        <p v-if="message" role="alert">{{ message }}</p>
        <p v-if="stale || !live" role="alert">
          {{
            stale
              ? 'Table changed. Reopen to review.'
              : 'Waiting for connection.'
          }}
        </p>
        <fieldset v-else :disabled="saving">
          <template v-if="mode === 'add'">
            <label
              >Table name<input v-model.trim="name" required maxlength="60"
            /></label>
            <label
              >Category<input
                v-model.trim="category"
                @change="applyDefault"
                list="category-options"
                required
                maxlength="40"
            /></label>
            <datalist id="category-options">
              <option v-for="c in categories" :key="c.id" :value="c.name" />
            </datalist>
          </template>
          <template v-if="mode === 'configure' || mode === 'add'">
            <label
              >Hourly rate (PHP)<input
                v-model="rate"
                type="number"
                min="0.01"
                max="1000000"
                step="0.01"
                required
            /></label>
            <p v-if="selected?.play">Rate changes apply to the next session.</p>
            <label v-else-if="selected" class="maintenance"
              ><input v-model="maintenance" type="checkbox" />
              Maintenance</label
            >
          </template>
          <template v-if="mode === 'transfer'">
            <label
              >Destination<select v-model="destination" required>
                <option value="" disabled>Choose a free table</option>
                <option v-for="to in available" :key="to.id" :value="to.id">
                  {{ to.name }}
                </option>
              </select></label
            >
            <p v-if="transferConflict" role="alert">
              This session would overlap a reservation at
              {{ localStamp(target!.reservation!.startsAt) }}.
            </p>
            <p>The original rate and play status will carry over.</p>
          </template>
          <PlayDuration
            v-if="mode === 'extend' && selected?.play"
            v-model="minutes"
            extension
            :from="extendFrom"
            :next="nextBooking"
            :hourly="selected.play.hourly"
            :discount="selected.play.discountPercent"
            :play="selected.play"
            :clock="now"
          />
          <p v-if="mode === 'extend' && afterClosing" role="alert">
            Extensions must fit within operating hours.
          </p>
          <p v-if="mode === 'externalSettlement'">
            Confirm payment was collected outside RackLuno. This releases the
            table without a POS receipt.
          </p>
          <p v-if="mode === 'stop'">
            Stopping freezes the final fee and keeps this table unavailable
            until settlement. This cannot be undone.
          </p>
          <template v-if="mode !== 'play'">
            <label
              >Reason<input v-model.trim="reason" maxlength="160" required
            /></label>
            <p v-if="mode === 'add' && tableLimitReached" role="status">
              {{ limitMessage }}
            </p>
            <button
              class="primary"
              :disabled="
                (mode === 'add' && tableLimitReached) ||
                (mode === 'transfer' && transferConflict) ||
                (mode === 'extend' &&
                  (afterClosing ||
                    !validDuration(minutes) ||
                    conflictsWithBooking(extendFrom, minutes, nextBooking)))
              "
            >
              {{
                {
                  extend: 'Confirm extension',
                  add: 'Save table',
                  configure: 'Save settings',
                  transfer: 'Confirm transfer',
                  externalSettlement: 'Confirm external settlement',
                  stop: 'Confirm stop',
                }[mode]
              }}
            </button>
          </template>
          <template v-else-if="selected">
            <button
              v-if="selected.play && pos"
              type="button"
              class="primary"
              @click="bill(selected.play.id)"
            >
              {{
                selected.play.status === 'Awaiting settlement'
                  ? 'Checkout'
                  : 'Orders & bill'
              }}
            </button>
            <template
              v-if="
                timers &&
                !selected.play &&
                !selected.maintenance &&
                current &&
                !held(current)
              "
            >
              <h3>Start session</h3>
              <p v-if="closes === null" role="status">Closed for walk-ins.</p>
              <p v-else-if="afterClosing" role="alert">
                Choose a shorter duration to finish by closing.
              </p>
              <p v-else-if="Number.isFinite(closes)">
                Closes {{ localStamp(new Date(closes).toISOString()) }}. Open
                time and overtime require a manual stop.
              </p>
              <PlayDuration
                v-model="minutes"
                :from="now"
                :hourly="selected.hourly"
                v-model:package-name="packageName"
                :rules="selected.pricing"
                :next="nextBooking"
              />
              <button
                type="button"
                class="primary"
                :disabled="
                  afterClosing ||
                  (selected.pricing.overtime && !!nextBooking) ||
                  (minutes !== 0 && !validDuration(minutes)) ||
                  conflictsWithBooking(now, minutes, nextBooking)
                "
                @click="submit('start')"
              >
                Start play
              </button>
            </template>
            <p v-if="current?.reservation">
              Reserved {{ localStamp(current.reservation.startsAt) }} –
              {{ localStamp(current.reservation.endsAt) }}. Use Bookings for
              check-in.
            </p>
            <p v-if="selected.play?.status === 'Awaiting settlement'">
              Final fee {{ php(selected.play.fee) }} · Awaiting settlement
              <button
                v-if="!pos"
                type="button"
                @click="choose('externalSettlement')"
              >
                Settle externally
              </button>
            </p>
            <template v-else-if="selected.play">
              <template v-if="selected.play.walkIn">
                <p
                  v-if="selected.play.plannedEnd"
                  :role="remaining(selected) <= 300000 ? 'alert' : undefined"
                >
                  Ends {{ playTime(Date.parse(selected.play.plannedEnd)) }} ·
                  {{ elapsed(Math.ceil(remaining(selected) / 1000) * 1000) }}
                  left
                </p>
                <button
                  type="button"
                  :disabled="closes === null"
                  @click="choose('extend')"
                >
                  <UIcon name="i-lucide-clock-3" />{{
                    selected.play.plannedEnd ? 'Extend time' : 'Set end time'
                  }}
                </button>
              </template>
              <template v-if="selected.play.status === 'Playing'">
                <label
                  >Pause reason<input v-model.trim="reason" maxlength="160"
                /></label>
                <button
                  type="button"
                  :disabled="!reason"
                  @click="submit('pause')"
                >
                  Pause
                </button>
              </template>
              <button
                v-else
                type="button"
                class="primary"
                @click="submit('resume')"
              >
                Resume
              </button>
              <button
                type="button"
                :disabled="!available.length"
                @click="choose('transfer')"
              >
                Transfer
              </button>
              <button type="button" @click="choose('stop')">Stop play</button>
            </template>
            <button v-if="manage" type="button" @click="choose('configure')">
              Table settings
            </button>
          </template>
        </fieldset>
      </form>
    </dialog>
  </section>
</template>
<style scoped>
.deadline {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 0.3rem;
  background: var(--tint);
  color: var(--accent);
  font-variant-numeric: tabular-nums;
  padding: 0.5rem;
  border-radius: 0.6rem;
  font-size: 0.82rem;
}
.urgent {
  color: var(--red);
  background: color-mix(in srgb, var(--red) 9%, var(--surface));
}
.urgent [role='alert'] {
  padding: 0;
  background: none;
}

.floor-overview {
  display: grid;
  grid-template-columns: minmax(14rem, 1fr) 2.9fr;
  gap: var(--tile-gap);
  margin-top: 0.35rem;
}
.occupancy {
  background: var(--club);
  border-radius: var(--radius);
  padding: 1.1rem;
  display: flex;
  align-items: center;
  gap: 0.95rem;
  color: white;
  box-shadow: var(--shadow);
}
.occupancy span {
  display: block;
  color: #c5eee1;
  font-size: 0.84rem;
  margin-top: 0.2rem;
}
.usage-ring {
  width: 4rem;
  aspect-ratio: 1;
  border-radius: 50%;
  background: conic-gradient(var(--rail-active) var(--used), #ffffff26 0);
  padding: 5px;
  flex: none;
}
.usage-ring strong {
  display: grid;
  place-items: center;
  height: 100%;
  border-radius: 50%;
  background: #0c3c39;
  font-variant-numeric: tabular-nums;
}
.filters-row {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(8rem, 100%), 1fr));
  gap: 0.7rem;
  align-items: stretch;
}
.filters-row button {
  min-width: 0;
  overflow-wrap: anywhere;
  --tone: var(--muted);
  flex-direction: column;
  align-items: flex-start;
  gap: 0.15rem;
  padding: 1rem 1.2rem;
  box-shadow: var(--shadow);
  border-radius: var(--radius);
}
.filters-row [data-state='Available'] {
  --tone: var(--accent);
}
.filters-row [data-state='Playing'] {
  --tone: var(--blue);
}
.filters-row :is([data-state='Paused'], [data-state='Reserved']) {
  --tone: var(--amber);
}
.filters-row [data-state='Awaiting settlement'] {
  --tone: var(--red);
}
.filter-label {
  font-size: 0.85rem;
  display: flex;
  align-items: center;
  gap: 0.5rem;
  color: var(--muted);
  font-weight: 600;
  text-align: left;
}
.filter-label:before {
  content: '';
  width: 0.52rem;
  aspect-ratio: 1;
  background: var(--tone);
  border-radius: 50%;
  flex: none;
}
.filters-row strong {
  font-size: 1.65rem;
  line-height: 1.3;
  letter-spacing: -0.04em;
}
.filters-row button[aria-pressed='true'] {
  border-color: var(--accent);
  box-shadow: inset 0 0 0 0.5px var(--accent);
  background: var(--tint);
  --tone: var(--accent);
}
.filters-row button[aria-pressed='true'] :is(strong, .filter-label) {
  color: var(--accent);
}
.table-tools {
  justify-content: flex-end;
}
.table-tools h3 {
  margin-right: auto;
  font-size: 1.2rem;
  letter-spacing: -0.03em;
}
.table-tools small {
  color: var(--muted);
  font-size: 0.84rem;
  margin-left: 0.25rem;
}
.table-tools select {
  width: auto;
  max-width: 13rem;
  font-size: 0.92rem;
}
.table-info {
  padding: 0.25rem 0;
  gap: 1.15rem;
}
.table-info.premium .table-art {
  color: #2883bc;
}
.table-info .meta {
  font-size: 0.88rem;
}
.table-info .meta strong {
  font-size: 1.05rem;
}
.tile-head strong {
  font-size: 1.18rem;
}
.table-tile {
  position: relative;
  gap: 0.8rem;
}
.table-tile:not([data-state='Available']) {
  border-color: color-mix(in srgb, var(--state) 40%, var(--edge));
}
.table-tile:enabled:hover {
  border-color: var(--state);
  box-shadow: 0 5px 18px #14293712;
}
@media (max-width: 900px) {
  .floor-overview {
    grid-template-columns: 1fr;
  }
  .occupancy {
    padding: 0.75rem 1rem;
  }
  .usage-ring {
    width: 3rem;
    padding: 4px;
    font-size: 0.85rem;
  }
  .occupancy div:last-child {
    display: flex;
    flex: 1;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.25rem;
  }
}
@media (max-width: 620px) {
  .floor-overview,
  .filters-row {
    gap: 0.5rem;
  }
  .floor-overview {
    margin-top: 0;
  }
  .filters-row {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .filters-row button {
    padding: 0.65rem 0.6rem;
    overflow-wrap: anywhere;
  }
  .filter-label {
    font-size: 0.76rem;
    gap: 0.3rem;
  }
  .filter-label:before {
    width: 0.38rem;
  }
  .filters-row strong {
    font-size: 1.25rem;
  }
  .table-tools h3 {
    display: none;
  }
  .table-tools select {
    width: 100%;
    max-width: none;
  }
}
</style>
