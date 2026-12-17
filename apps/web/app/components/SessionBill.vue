<script setup lang="ts">
import {
  tender,
  type Register,
  type FloorTable,
  type PosCommand,
  type Tender,
} from '@rackluno/shared'
import { itemTotal, balances } from '@rackluno/billing'
const props = defineProps<{
  table: FloorTable
  play: NonNullable<FloorTable['play']>
  state: Register
  fee: number
  manage: boolean
  staff: boolean
}>()
const emit = defineEmits<{ command: [cmd: PosCommand]; register: [] }>()
const due = computed(() => props.fee + itemTotal(props.play.items))
const selected = ref('')
const available = computed(() =>
  props.state.menu.map((item) => ({
    ...item,
    remaining:
      item.onHand -
      props.play.items
        .filter((line) => line.itemId === item.id)
        .reduce((sum, line) => sum + line.quantity, 0),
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
    .filter((m) => m.remaining < 0)
    .map((m) => m.name)
    .join(', '),
)
const qty = ref(1)
const voidId = ref('')
const why = ref('')
const key = crypto.randomUUID()
const amounts = reactive<Record<Tender, string>>({
  CASH: '',
  GCASH: '',
  MAYA: '',
  CARD: '',
})
const payments = computed(() =>
  tender.options
    .filter((m) => amounts[m] !== '' && centavos(amounts[m]) !== 0)
    .map((method) => ({ method, amount: centavos(amounts[method]) })),
)
const remaining = computed(
  () => due.value - payments.value.reduce((sum, p) => sum + p.amount, 0),
)
function target() {
  return {
    tableId: props.table.id,
    sessionId: props.play.id,
    version: props.table.version,
  }
}
function checkout() {
  const shift = props.state.shift
  if (!shift || shift.closedAt || !balances(due.value, payments.value)) return
  emit('command', {
    action: 'checkout',
    ...target(),
    shiftId: shift.id,
    checkoutKey: key,
    payments: payments.value,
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
        v-if="state.menu.length"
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
              {{ m.remaining > 0 ? m.remaining + ' available' : 'Unavailable' }}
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
      <p v-else>No menu items yet. A manager can add items in Register.</p>
      <p>Stop play before settling this bill.</p>
    </template>
    <template v-else-if="!staff && !voidId">
      <button
        v-if="!state.shift || state.shift.closedAt"
        @click="emit('register')"
      >
        Open a shift to settle
      </button>
      <form v-else @submit.prevent="checkout">
        <h3>Record payment</h3>
        <p>
          Enter each amount in PHP. Verify any electronic payment separately.
          These entries are manual.
        </p>
        <div class="tenders">
          <label v-for="method in tender.options" :key="method"
            >{{ methodNames[method] }}
            <input
              v-model="amounts[method]"
              inputmode="decimal"
              type="number"
              min="0"
              step="0.01"
              placeholder="0.00"
            />
          </label>
        </div>
        <p class="balance" role="status">
          {{
            Number.isFinite(remaining)
              ? 'Remaining ' + php(remaining)
              : 'Check payment amounts'
          }}
        </p>
        <button
          class="primary"
          :disabled="!!shortage || !balances(due, payments)"
        >
          Settle {{ php(due) }}
        </button>
      </form>
    </template>
  </div>
</template>
