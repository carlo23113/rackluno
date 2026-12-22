<script setup lang="ts">
import { useAccess } from '../stores/access'
const access = useAccess()
const tracked = computed(() => access.enabled('INVENTORY'))
import {
  type Register,
  type FloorTable,
  type PosCommand,
  type Tender,
} from '@rackluno/shared'
import { itemTotal } from '@rackluno/billing'
const props = defineProps<{
  table: FloorTable
  play: NonNullable<FloorTable['play']>
  state: Register
  fee: number
  manage: boolean
  staff: boolean
  grid?: boolean
}>()
const emit = defineEmits<{ command: [cmd: PosCommand]; register: [] }>()
const due = computed(() => props.fee + itemTotal(props.play.items))
const selected = ref('')
const available = computed(() =>
  props.state.menu.map((item) => ({
    ...item,
    remaining: tracked.value ? item.available : 99,
  })),
)
const limit = computed(() =>
  Math.min(
    99,
    available.value.find((m) => m.id === selected.value)?.remaining ?? 0,
  ),
)
const shortage = computed(() =>
  available.value
    .filter(
      (m) =>
        tracked.value &&
        m.reserved > m.onHand &&
        props.play.items.some((line) => line.itemId === m.id),
    )
    .map((m) => m.name)
    .join(', '),
)
const qty = ref(1)
const voidId = ref('')
const why = ref('')
const key = crypto.randomUUID()
function target() {
  return {
    tableId: props.table.id,
    sessionId: props.play.id,
    version: props.table.version,
  }
}
function checkout(payments: { method: Tender; amount: number }[]) {
  const shift = props.state.shift
  if (!shift || shift.closedAt) return
  emit('command', {
    action: 'checkout',
    ...target(),
    shiftId: shift.id,
    checkoutKey: key,
    payments,
  })
}
</script>
<template>
  <div class="pos-stack">
    <strong class="bill-status"
      ><UIcon name="i-lucide-clock-3" />{{ play.status }}</strong
    >
    <p v-if="shortage" role="alert">
      Insufficient stock for {{ shortage }}. Ask a manager to restock or void
      the affected lines.
    </p>
    <div class="ledger-row">
      <span
        >Table play
        <template v-if="play.discountPercent"
          >({{ play.discountPercent }}% member discount applied)</template
        >
        · {{ php(play.hourly) }}/hr</span
      >{{ php(fee) }}
    </div>
    <div v-for="line in play.items" :key="line.id" class="ledger-row">
      <span>{{ line.name }} · {{ line.quantity }} × {{ php(line.price) }}</span>
      <strong>{{ php(line.price * line.quantity) }}</strong>
      <button
        v-if="manage"
        type="button"
        :aria-label="'Void ' + line.name"
        @click="voidId = line.id"
      >
        Void
      </button>
    </div>
    <form
      v-if="voidId"
      @submit.prevent="
        emit('command', {
          action: 'void',
          ...target(),
          lineId: voidId,
          reason: why,
        })
      "
    >
      <label
        >Void reason<input v-model.trim="why" required maxlength="160"
      /></label>
      <button :disabled="!why">Confirm void</button>
      <button type="button" @click="voidId = ''">Cancel</button>
    </form>
    <strong class="ledger-row grand"
      ><span>{{
        play.status === 'Awaiting settlement' ? 'Amount due' : 'Running total'
      }}</span
      >{{ php(due) }}</strong
    >
    <template v-if="play.status !== 'Awaiting settlement'">
      <form
        v-if="!grid && state.menu.length"
        @submit.prevent="
          emit('command', {
            action: 'order',
            ...target(),
            itemId: selected,
            quantity: qty,
          })
        "
      >
        <label
          >Menu item<select v-model="selected" required>
            <option disabled value="">Choose food or drink</option>
            <option
              v-for="m in available"
              :key="m.id"
              :value="m.id"
              :disabled="m.remaining <= 0"
            >
              {{ m.name }} · {{ php(m.price) }} ·
              {{
                !tracked
                  ? 'Available'
                  : m.remaining > 0
                    ? m.remaining + ' available'
                    : m.onHand
                      ? 'Fully reserved'
                      : 'Unavailable'
              }}
            </option>
          </select></label
        >
        <label
          >Quantity<input
            v-model.number="qty"
            required
            type="number"
            min="1"
            :max="limit || 99"
        /></label>
        <button class="primary" :disabled="!selected || qty > limit">
          Add to bill
        </button>
      </form>
      <p v-else-if="!grid">
        No menu items yet. A manager can add items in Register.
      </p>
      <p>Stop play before settling this bill.</p>
    </template>
    <template v-else-if="!staff && !voidId">
      <button
        v-if="!state.shift || state.shift.closedAt"
        @click="emit('register')"
      >
        Open a shift to settle
      </button>
      <PaymentPanel v-else :due="due" :shortage="!!shortage" @pay="checkout" />
    </template>
  </div>
</template>
