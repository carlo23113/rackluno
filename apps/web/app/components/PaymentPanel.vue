<script setup lang="ts">
import { tender, type Tender } from '@rackluno/shared'
import { balances } from '@rackluno/billing'
const props = defineProps<{ due: number; shortage: boolean }>()
const emit = defineEmits<{
  pay: [payments: { method: Tender; amount: number }[]]
}>()
const amounts = reactive<Record<Tender, string>>({
  CASH: '',
  GCASH: '',
  MAYA: '',
  CARD: '',
})
const result = computed(() => calculateTender(props.due, amounts))
const ready = computed(
  () =>
    !props.shortage &&
    !!result.value.payments &&
    balances(props.due, result.value.payments),
)
function exactCash() {
  const { cashDue } = result.value
  if (cashDue) amounts.CASH = (cashDue / 100).toFixed(2)
}
function checkout() {
  if (ready.value && result.value.payments) emit('pay', result.value.payments)
}
</script>
<template>
  <form class="pos-stack payment" @submit.prevent="checkout">
    <h3>Record payment</h3>
    <p>Enter amounts in PHP. Verify electronic payments separately.</p>
    <div class="tenders">
      <label v-for="method in tender.options" :key="method"
        >{{ method === 'CASH' ? 'Cash received' : methodNames[method] }}
        <input
          v-model="amounts[method]"
          inputmode="decimal"
          type="text"
          placeholder="0.00"
        />
      </label>
    </div>
    <button
      v-if="due"
      type="button"
      :disabled="!result.cashDue"
      @click="exactCash"
    >
      Exact cash
    </button>
    <div class="balance" role="status" aria-atomic="true">
      <span v-if="result.error">{{ result.error }}</span>
      <template v-else>
        <div
          v-if="result.cashDue && result.remaining !== result.cashDue"
          class="ledger-row"
        >
          <span>Cash due</span><span>{{ php(result.cashDue) }}</span>
        </div>
        <div v-if="result.remaining" class="ledger-row">
          <span>Remaining</span><span>{{ php(result.remaining) }}</span>
        </div>
        <div v-else-if="result.cashDue" class="ledger-row change">
          <span>Change</span><span>{{ php(result.change) }}</span>
        </div>
        <span v-else>Remaining {{ php(0) }}</span>
      </template>
    </div>
    <button class="primary" :disabled="!ready">Settle {{ php(due) }}</button>
  </form>
</template>

<style scoped>
.payment {
  padding: 0;
}
.change {
  color: var(--accent);
  font-size: 1.15em;
}
.ledger-row + .ledger-row {
  margin-top: 0.5rem;
}
</style>
