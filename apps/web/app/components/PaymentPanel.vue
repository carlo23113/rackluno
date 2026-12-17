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
const payments = computed(() =>
  tender.options
    .filter((m) => amounts[m] !== '' && centavos(amounts[m]) !== 0)
    .map((method) => ({ method, amount: centavos(amounts[method]) })),
)
const remaining = computed(
  () => props.due - payments.value.reduce((sum, p) => sum + p.amount, 0),
)
function checkout() {
  if (!props.shortage && balances(props.due, payments.value))
    emit('pay', payments.value)
}
</script>
<template>
  <form class="pos-stack payment" @submit.prevent="checkout">
    <h3>Record payment</h3>
    <p>Enter amounts in PHP. Verify electronic payments separately.</p>
    <button
      v-if="due"
      type="button"
      @click="
        tender.options.forEach(
          (m) => (amounts[m] = m === 'CASH' ? (due / 100).toFixed(2) : ''),
        )
      "
    >
      Exact cash
    </button>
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
    <button class="primary" :disabled="!!shortage || !balances(due, payments)">
      Settle {{ php(due) }}
    </button>
  </form>
</template>

<style scoped>
.payment {
  padding: 0;
}
</style>
