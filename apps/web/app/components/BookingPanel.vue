<script setup lang="ts">
import ReservationAvailability from './ReservationAvailability.vue'
import CustomerDialog from './CustomerDialog.vue'
import {
  bookingList,
  hoursLabel,
  closingTime,
  outsideHours,
  type BookingList,
  type BookingCommand,
  type FloorCommand,
  type Branch,
  type Profile,
} from '@rackluno/shared'
import { useAccess, ApiError } from '../stores/access'
const props = defineProps<{
  branch: Branch
  role: Profile['memberships'][number]['role']
}>()
const emit = defineEmits<{ started: [] }>()
const access = useAccess()
const availability = ref<InstanceType<typeof ReservationAvailability>>()
const reservations = computed(() => access.enabled('RESERVATIONS'))
const members = computed(() => access.enabled('MEMBERSHIPS'))
const self = props.role === 'CUSTOMER'
const path =
  '/businesses/' + props.branch.businessId + '/branches/' + props.branch.id
const data = shallowRef<BookingList>()
const busy = ref(false),
  error = ref(''),
  notice = ref('')
const packageName = ref('')
const tableId = ref(''),
  customerId = ref(''),
  start = ref(''),
  end = ref('')
watch(
  () => tableId.value,
  () => {
    packageName.value = ''
  },
)
async function chooseAlternative(id: string) {
  if (!table(id)) await refresh()
  if (table(id)) tableId.value = id
}
const customerDialog = ref<InstanceType<typeof CustomerDialog>>()
async function created(email: string) {
  notice.value = 'Customer account created.'
  await refresh()
  customerId.value =
    data.value?.customers.find((c) => c.email === email)?.userId ?? ''
}
function beginCancel(id: string) {
  cancelId.value = id
  cancelReason.value = ''
}
const cancelId = ref(''),
  cancelReason = ref('')
const now = ref(0)
let receivedAt = 0
const upcoming = computed(
  () =>
    data.value?.reservations.filter((r) => Date.parse(r.endsAt) > now.value) ??
    [],
)
const table = (id: string) => data.value?.tables.find((t) => t.id === id)
const member = (id: string) =>
  data.value?.customers.find((c) => c.userId === id)
const selected = computed(() => table(tableId.value))
const active = (r: BookingList['reservations'][number]) =>
  Date.parse(r.startsAt) <= now.value && now.value < Date.parse(r.endsAt)
const walkMinutes = ref(0)
const afterClosing = computed(() => {
  const close = closingTime(data.value?.operatingHours ?? null, now.value)
  return close === null || now.value + walkMinutes.value * 60000 > close
})
const nextBooking = computed(
  () => upcoming.value.find((r) => r.tableId === tableId.value)?.startsAt,
)
const reserved = computed(() =>
  data.value?.reservations.some(
    (r) => r.tableId === tableId.value && active(r),
  ),
)
let timer: number
onMounted(() => {
  void refresh()
  timer = window.setInterval(() => {
    if (data.value)
      now.value = data.value.serverTime + performance.now() - receivedAt
  }, 1000)
})
onUnmounted(() => window.clearInterval(timer))
async function refresh() {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    data.value = bookingList.parse(
      await access.floorRequest(path + '/bookings'),
    )
    if (self) customerId.value = data.value.customers[0]?.userId ?? ''
    if (!member(customerId.value)) customerId.value = ''
    if (!table(tableId.value)) tableId.value = ''
    receivedAt = performance.now()
    now.value = data.value.serverTime
    availability.value?.refresh()
  } catch {
    data.value = undefined
    error.value =
      'Cannot load bookings. Check your connection and permissions, then refresh.'
  } finally {
    busy.value = false
  }
}
async function submit(
  command:
    | Extract<BookingCommand, { action: 'reserve' | 'cancel' }>
    | Extract<FloorCommand, { action: 'start' }>,
) {
  if (busy.value) return
  busy.value = true
  notice.value = error.value = ''
  try {
    await access.floorRequest(
      path + (command.action === 'start' ? '/floor' : '/bookings'),
      command,
    )
    if (command.action === 'start') {
      emit('started')
      return
    }
    notice.value = {
      reserve: 'Table reserved.',
      cancel: 'Booking cancelled.',
    }[command.action]
    if (command.action === 'reserve') start.value = end.value = ''
    cancelId.value = cancelReason.value = ''
  } catch (e) {
    const status = e instanceof ApiError ? e.status : 0
    if (command.action === 'reserve' && [409, 422, 404].includes(status)) {
      availability.value?.refresh()
      error.value =
        status === 404
          ? 'Customer or table unavailable. Refresh bookings and review your selection.'
          : 'Reservation not saved. Review the updated availability.'
      return
    }
    error.value =
      status === 422
        ? outsideHours
        : status === 409
          ? 'Table or booking unavailable. Refresh and check the time slot.'
          : status === 400
            ? 'Check all fields and choose a future time.'
            : 'Could not confirm the action. Refresh and check access before retrying.'
    return
  } finally {
    busy.value = false
  }
  await refresh()
}
function reserve() {
  const from = new Date(start.value + '+08:00'),
    to = new Date(end.value + '+08:00')
  if (!(from.getTime() > now.value && to > from)) {
    error.value = 'Choose a future start and a later end in Manila time.'
    return
  }
  if (!availability.value?.ready) return
  void submit({
    action: 'reserve',
    tableId: tableId.value,
    customerId: customerId.value,
    startsAt: from.toISOString(),
    endsAt: to.toISOString(),
  })
}
function play(id: string, reservationId?: string) {
  const t = table(id)
  if (t && t.version !== undefined)
    void submit({
      action: 'start',
      reason: reservationId ? 'Reservation check-in' : 'Member walk-in',
      tableId: id,
      version: t.version,
      ...(reservationId
        ? { reservationId }
        : {
            customerId: customerId.value,
            minutes:
              packageName.value || walkMinutes.value === 0
                ? undefined
                : walkMinutes.value,
            packageName: packageName.value || undefined,
          }),
    })
}
</script>
<template>
  <section class="bookings">
    <div class="floor-head">
      <h2>
        {{
          self ? 'My bookings' : reservations ? 'Bookings' : 'Member walk-ins'
        }}
      </h2>
      <button :disabled="busy" @click="refresh">
        <UIcon name="i-lucide-refresh-cw" />Refresh bookings
      </button>
    </div>
    <p role="status">{{ busy ? 'Working…' : notice }}</p>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-if="data?.operatingHours">
      Manila hours · {{ hoursLabel(data.operatingHours) }}
    </p>
    <fieldset v-if="data" :disabled="busy">
      <div class="booking-layout">
        <div class="box account-card" :class="{ personal: self }">
          <div v-if="self" class="club-member">
            <UIcon name="i-lucide-contact-round" /><span>{{
              branch.name
            }}</span>
          </div>
          <div class="floor-head">
            <p class="kicker">{{ self ? 'My account' : 'Customer account' }}</p>
            <button v-if="role === 'OWNER'" @click="customerDialog?.open()">
              <UIcon name="i-lucide-plus" />New customer
            </button>
          </div>
          <strong v-if="self">{{ access.user?.email }}</strong>
          <label v-if="!self"
            >Customer<select v-model="customerId">
              <option value="" disabled>Choose customer</option>
              <option
                v-for="c in data.customers"
                :key="c.userId"
                :value="c.userId"
              >
                {{ c.email }}
              </option>
            </select></label
          >
          <p v-if="!data.customers.length">
            No customer accounts yet. An owner can create one.
          </p>
          <strong v-if="members && member(customerId)"
            >Membership · {{ member(customerId)?.discountPercent }}% off table
            play</strong
          >
          <p v-if="members">
            Discounts apply at the start of play. Food and drinks stay at full
            price.
          </p>
        </div>
        <form class="box" @submit.prevent="reserve">
          <h3 v-if="reservations">
            <UIcon name="i-lucide-calendar-plus" /> Reserve a table
          </h3>
          <p v-if="!data.tables.length">No tables at this branch yet.</p>
          <template v-else>
            <label
              >Booking table<select v-model="tableId" required>
                <option value="" disabled>Choose table</option>
                <option
                  v-for="t in data.tables"
                  :key="t.id"
                  :value="t.id"
                  :disabled="t.maintenance"
                >
                  {{ t.name }}{{ t.maintenance ? ' · Maintenance' : '' }}
                </option>
              </select></label
            >
            <template v-if="reservations"
              ><div class="times">
                <label
                  >Start (Manila)<input
                    v-model="start"
                    type="datetime-local"
                    required
                /></label>
                <label
                  >End (Manila)<input
                    v-model="end"
                    type="datetime-local"
                    required
                /></label>
              </div>
              <ReservationAvailability
                ref="availability"
                :path="path + '/bookings'"
                :table-id="tableId"
                :start="start"
                :end="end"
                :now="now"
                @choose="chooseAlternative"
              />
              <div class="floor-head">
                <button
                  class="primary"
                  :disabled="!customerId || !availability?.ready"
                >
                  Reserve table
                </button>
              </div>
            </template>
            <div
              v-if="!self && selected && members && access.enabled('TIMERS')"
              class="walk"
            >
              <h3>Member walk-in</h3>
              <p v-if="afterClosing" role="alert">
                Walk-ins must fit within operating hours.
              </p>
              <PlayDuration
                v-if="
                  selected.hourly &&
                  !reserved &&
                  !selected.maintenance &&
                  !selected.occupied
                "
                v-model="walkMinutes"
                v-model:package-name="packageName"
                :rules="selected.pricing"
                :hourly="selected.hourly"
                :discount="member(customerId)?.discountPercent"
                :next="nextBooking"
                :from="now"
              />
              <p v-else>Table unavailable for a walk-in.</p>
              <button
                type="button"
                :disabled="
                  afterClosing ||
                  (selected?.pricing?.overtime && !!nextBooking) ||
                  !customerId ||
                  !selected ||
                  (walkMinutes !== 0 && !validDuration(walkMinutes)) ||
                  conflictsWithBooking(now, walkMinutes, nextBooking) ||
                  selected.occupied ||
                  selected.maintenance ||
                  reserved
                "
                @click="play(tableId)"
              >
                Start member walk-in
              </button>
            </div>
          </template>
        </form>
      </div>
      <h3 v-if="reservations">Current and upcoming reservations</h3>
      <p v-if="reservations && !upcoming.length" class="empty">
        <UIcon name="i-lucide-calendar-days" />No reservations yet.
      </p>
      <article v-for="r in upcoming" :key="r.id" class="box">
        <div class="floor-head">
          <strong
            >{{ table(r.tableId)?.name }} ·
            {{
              r.checkedIn
                ? 'Checked in'
                : active(r)
                  ? 'Reserved now'
                  : 'Upcoming'
            }}</strong
          >
          <p v-if="!self">
            {{ member(r.customerId)?.email ?? 'Inactive customer' }}
          </p>
        </div>
        <p>
          {{ localStamp(r.startsAt) }} – {{ localStamp(r.endsAt) }} · Manila
        </p>
        <template v-if="!r.checkedIn">
          <div class="floor-head">
            <button
              v-if="!self && active(r) && access.enabled('TIMERS')"
              class="primary"
              :disabled="!member(r.customerId) || table(r.tableId)?.occupied"
              @click="play(r.tableId, r.id)"
            >
              {{
                table(r.tableId)?.occupied
                  ? 'Table occupied'
                  : 'Check in and start play'
              }}
            </button>
            <button @click="beginCancel(r.id)">Cancel booking</button>
          </div>
          <form
            v-if="cancelId === r.id"
            @submit.prevent="
              submit({
                action: 'cancel',
                reservationId: r.id,
                reason: cancelReason,
              })
            "
          >
            <label
              >Cancellation reason<input
                v-model.trim="cancelReason"
                maxlength="160"
                required
            /></label>
            <button :disabled="!cancelReason">Confirm cancellation</button>
          </form>
        </template>
      </article>
    </fieldset>
    <CustomerDialog
      v-if="role === 'OWNER'"
      ref="customerDialog"
      :branch="branch"
      @created="created"
    />
  </section>
</template>
<style scoped>
.booking-layout {
  display: grid;
  gap: var(--gap);
  grid-template-columns: minmax(0, 1fr);
  align-items: start;
}
@media (min-width: 960px) {
  .booking-layout {
    grid-template-columns: minmax(16rem, 1fr) minmax(0, 1.85fr);
  }
}
.booking-layout .account-card.personal {
  background:
    radial-gradient(ellipse at top right, #177862, transparent 70%), var(--club);
  color: white;
  border: 0;
  position: relative;
  isolation: isolate;
  overflow: hidden;
  padding: var(--pad);
}
.personal::after {
  content: '';
  position: absolute;
  inset: 0;
  background: repeating-radial-gradient(
    circle at 105% 0%,
    transparent 0 11px,
    #ffffff20 12px,
    transparent 13px
  );
  mask-image: linear-gradient(260deg, black, transparent 52%);
  z-index: -1;
}
.personal p {
  color: #d4eee7;
}
.personal .kicker {
  color: var(--rail-active);
}
.personal .club-member {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  font-weight: 650;
  margin-bottom: 0.5rem;
}
.personal .club-member .iconify {
  width: 1.8rem;
  height: 1.8rem;
}
.personal strong {
  font-size: 1.1rem;
  letter-spacing: -0.02em;
}
.personal strong + strong {
  padding-top: 1rem;
  border-top: 1px solid #ffffff38;
  font-size: 0.94rem;
  color: #a9f5d3;
}
.personal p:last-child {
  font-size: 0.86rem;
}
.booking-layout form h3 {
  display: flex;
  align-items: center;
  gap: 0.6rem;
}
.booking-layout form h3 .iconify {
  color: var(--accent);
}
article.box {
  border-left: 4px solid var(--accent);
}

.walk {
  display: grid;
  gap: 0.85rem;
  border-top: 1px solid var(--edge);
  padding-top: 1rem;
}
.box {
  display: grid;
  gap: 1rem;
  min-width: 0;
  padding: var(--gap);
  background: var(--surface);
  border: 1px solid var(--edge);
  border-radius: var(--radius);
  overflow-wrap: anywhere;
}
details.box {
  display: block;
}
.box form {
  padding: 1rem 0;
}
summary,
h3 {
  font-weight: 700;
  font-size: 1.1rem;
}
summary {
  cursor: pointer;
  padding: 0.65rem 0;
}
.times {
  display: grid;
  gap: 1rem;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 16rem), 1fr));
}
</style>
