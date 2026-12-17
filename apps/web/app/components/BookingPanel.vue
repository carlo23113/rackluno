<script setup lang="ts">
import {
  bookingList,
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
const self = props.role === 'CUSTOMER'
const path =
  '/businesses/' + props.branch.businessId + '/branches/' + props.branch.id
const data = shallowRef<BookingList>()
const busy = ref(false),
  error = ref(''),
  notice = ref('')
const tableId = ref(''),
  customerId = ref(''),
  start = ref(''),
  end = ref('')
const password = ref(''),
  email = ref(''),
  rate = ref(0),
  reason = ref('')
const newRate = ref(0),
  changeReason = ref('')
watch(customerId, () => {
  newRate.value = member(customerId.value)?.discountPercent ?? 0
  changeReason.value = ''
})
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
  } catch {
    data.value = undefined
    error.value =
      'Cannot load bookings. Check your connection and permissions, then refresh.'
  } finally {
    busy.value = false
  }
}
async function submit(
  command: BookingCommand | Extract<FloorCommand, { action: 'start' }>,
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
      enroll: 'Customer account created.',
      discount: 'Membership updated.',
    }[command.action]
    if (command.action === 'reserve') start.value = end.value = ''
    if (command.action === 'discount') changeReason.value = ''
    if (command.action === 'enroll') {
      email.value = ''
      rate.value = 0
      reason.value = ''
    }
    cancelId.value = cancelReason.value = ''
  } catch (e) {
    const status = e instanceof ApiError ? e.status : 0
    error.value =
      status === 409
        ? command.action === 'enroll'
          ? 'Account unavailable.'
          : 'Table or booking unavailable. Refresh and check the time slot.'
        : status === 400
          ? 'Check all fields and choose a future time.'
          : 'Could not confirm the action. Refresh and check access before retrying.'
    return
  } finally {
    busy.value = false
    password.value = ''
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
            minutes: walkMinutes.value === 0 ? undefined : walkMinutes.value,
          }),
    })
}
</script>
<template>
  <section class="bookings">
    <div class="floor-head">
      <h2>{{ self ? 'My bookings' : 'Bookings and memberships' }}</h2>
      <button :disabled="busy" @click="refresh">
        <UIcon name="i-lucide-refresh-cw" />Refresh bookings
      </button>
    </div>
    <p role="status">{{ busy ? 'Working…' : notice }}</p>
    <p v-if="error" role="alert">{{ error }}</p>
    <fieldset v-if="data" :disabled="busy">
      <div class="box">
        <p class="kicker">Customer account</p>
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
          No customer accounts yet. An owner can create one below.
        </p>
        <strong v-if="member(customerId)"
          >Membership · {{ member(customerId)?.discountPercent }}% off table
          play</strong
        >
        <p>
          Discounts apply at the start of play. Food and drinks stay at full
          price.
        </p>
      </div>
      <div v-if="role === 'OWNER'" class="cards">
        <details class="box">
          <summary>Create customer account</summary>
          <form
            @submit.prevent="
              submit({
                action: 'enroll',
                email,
                password,
                discountPercent: rate,
                reason,
              })
            "
          >
            <label
              >Customer email<input
                v-model.trim="email"
                type="email"
                autocomplete="off"
                required
                maxlength="254"
            /></label>
            <label
              >New password (16+ characters)<input
                v-model="password"
                type="password"
                autocomplete="new-password"
                minlength="16"
                maxlength="256"
                required
            /></label>
            <label
              >Initial discount (%)<input
                v-model.number="rate"
                type="number"
                min="0"
                max="100"
                required
            /></label>
            <label
              >Enrollment reason<input
                v-model.trim="reason"
                required
                maxlength="160"
            /></label>
            <button class="primary">Create account</button>
          </form>
        </details>
        <details class="box">
          <summary>Change membership</summary>
          <form
            v-if="member(customerId)"
            @submit.prevent="
              submit({
                action: 'discount',
                customerId,
                discountPercent: newRate,
                reason: changeReason,
              })
            "
          >
            <p>
              {{ member(customerId)?.email }} · All branches of this business
            </p>
            <label
              >New discount (%)<input
                v-model.number="newRate"
                type="number"
                min="0"
                max="100"
                required
            /></label>
            <label
              >Change reason<input
                v-model.trim="changeReason"
                required
                maxlength="160"
            /></label>
            <button class="primary">Update discount</button>
          </form>
          <p v-else>Select a customer first.</p>
        </details>
      </div>
      <form class="box" @submit.prevent="reserve">
        <h3><UIcon name="i-lucide-calendar-plus" /> Reserve a table</h3>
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
          <div class="times">
            <label
              >Start (Manila)<input
                v-model="start"
                type="datetime-local"
                required
            /></label>
            <label
              >End (Manila)<input v-model="end" type="datetime-local" required
            /></label>
          </div>
          <div class="floor-head">
            <button class="primary" :disabled="!customerId">
              Reserve table
            </button>
          </div>
          <div v-if="!self && selected" class="walk">
            <h3>Member walk-in</h3>
            <PlayDuration
              v-if="
                selected.hourly &&
                !reserved &&
                !selected.maintenance &&
                !selected.occupied
              "
              v-model="walkMinutes"
              :hourly="selected.hourly"
              :discount="member(customerId)?.discountPercent"
              :next="nextBooking"
              :from="now"
            />
            <p v-else>Table unavailable for a walk-in.</p>
            <button
              type="button"
              :disabled="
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
      <h3>Current and upcoming reservations</h3>
      <p v-if="!upcoming.length">No reservations yet.</p>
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
          <p v-if="!self">{{ member(r.customerId)?.email }}</p>
        </div>
        <p>
          {{ localStamp(r.startsAt) }} – {{ localStamp(r.endsAt) }} · Manila
        </p>
        <template v-if="!r.checkedIn">
          <div class="floor-head">
            <button
              v-if="!self && active(r)"
              class="primary"
              :disabled="table(r.tableId)?.occupied"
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
  </section>
</template>
<style scoped>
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
