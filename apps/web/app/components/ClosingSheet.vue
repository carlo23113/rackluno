<script setup lang="ts">
import type { DailyClosing } from '@rackluno/shared'
import { methodNames, php } from '../utils/pos'
const props = defineProps<{ data: DailyClosing; business: string }>()
const stamp = (value: string) =>
  new Date(value).toLocaleString('en-PH', {
    timeZone: 'Asia/Manila',
    dateStyle: 'medium',
    timeStyle: 'short',
  })
const review = computed(() => {
  const { reconciliation: r, cash, unsettled } = props.data
  return !!(
    cash.pending ||
    cash.discrepancies ||
    cash.difference ||
    unsettled ||
    r.mismatches ||
    r.difference ||
    r.itemDifference
  )
})
const empty = computed(
  () =>
    !props.data.totals.sales &&
    !props.data.totals.refunds &&
    !props.data.drawers.length &&
    !props.data.unsettled &&
    !props.data.categories.length,
)
</script>
<template>
  <div class="sheet">
    <div class="panel overview">
      <h3>Daily sales closing · {{ data.date }}</h3>
      <p>{{ business }} · {{ data.branch }}</p>
      <p>
        Manila time · Cutoff {{ stamp(data.cutoff) }} · Generated
        {{ stamp(data.generatedAt) }}
      </p>
      <strong role="status" :class="{ warn: review }">{{
        empty
          ? 'No activity for this date'
          : review
            ? 'Review required'
            : 'Recorded amounts match'
      }}</strong>
      <p>
        {{ data.cash.pending }} drawers pending ·
        {{ data.cash.discrepancies }} drawers with variance ·
        {{ data.unsettled }} unsettled sessions at cutoff
      </p>
      <p>
        {{ data.reconciliation.mismatches }} receipts with discrepancies ·
        Payments vs sales {{ php(data.reconciliation.difference) }} · Items and
        fees vs sales {{ php(data.reconciliation.itemDifference) }} · Cash vs
        shifts {{ php(data.cash.difference) }}
      </p>
    </div>
    <div class="numbers">
      <div
        v-for="(amount, label) in {
          'Gross sales': data.totals.gross,
          Refunds: data.totals.returned,
          'Net sales': data.totals.net,
          'Net payments': data.reconciliation.paymentNet,
        }"
        :key="label"
        class="panel"
      >
        <p>{{ label }}</p>
        <strong>{{ php(amount) }}</strong>
      </div>
    </div>
    <div class="panel">
      <h3>Sales breakdown</h3>
      <p>
        {{ data.totals.sales }} sales · {{ data.totals.refunds }} refunds · Net
        table fees {{ php(data.totals.tableRevenue) }} · Net product sales
        {{ php(data.totals.productRevenue) }}
      </p>
      <p>
        Expenses {{ php(data.totals.expenses) }} · Recorded product costs
        {{ php(data.totals.recordedCost) }} · Estimated profit
        {{ php(data.totals.profit) }}
      </p>
      <p v-if="data.totals.fallbackUnits" class="warn">
        {{ data.totals.fallbackUnits }} net units without a recorded cost use a
        zero estimate.
      </p>
    </div>
    <ReportGrid
      title="Payments by method"
      :columns="['Method', 'Sales', 'Refunds', 'Net']"
      :rows="
        data.payments.map((p) => [
          methodNames[p.method],
          php(p.gross),
          php(p.returned),
          php(p.net),
        ])
      "
    />
    <section class="panel">
      <h3>Cash drawer reconciliation</h3>
      <p>
        All drawers expected {{ php(data.cash.expected) }} · Closed drawers
        expected {{ php(data.cash.closedExpected) }} · Counted
        {{ php(data.cash.counted) }} · Variance {{ php(data.cash.variance) }}
      </p>
      <p>
        Cash carried forward includes prior sales less refunds on overnight
        shifts. Expenses are tracked separately. Verify electronic payments
        against provider records.
      </p>
      <p v-if="!data.drawers.length">No shifts for this date.</p>
      <article v-for="d in data.drawers" :key="d.id" class="shift">
        <b>{{ d.cashier }}</b>
        <p>
          Opened {{ stamp(d.openedAt) }} ·
          {{ d.closedAt ? 'Closed ' + stamp(d.closedAt) : 'Open at cutoff' }}
        </p>
        <p>
          Opening {{ php(d.opening) }} · Prior net {{ php(d.priorNet) }} · Cash
          sales {{ php(d.cashSales) }} · Cash refunds {{ php(d.cashRefunds) }}
        </p>
        <p>
          Expected {{ php(d.expected) }} · Counted
          {{ d.counted === null ? 'Pending' : php(d.counted) }} ·
          <b :class="{ warn: d.variance !== 0 }">{{
            d.variance === null
              ? 'Awaiting count'
              : d.variance === 0
                ? 'Balanced'
                : (d.variance > 0 ? 'Over ' : 'Short ') +
                  php(Math.abs(d.variance))
          }}</b>
        </p>
      </article>
    </section>
    <ReportGrid
      v-if="data.categories.length"
      title="Expenses by category"
      :columns="['Category', 'Entries', 'Amount']"
      :rows="data.categories.map((c) => [c.name, c.count, php(c.amount)])"
    />
    <p>This report is a snapshot. It does not close shifts or lock sales.</p>
  </div>
</template>
<style scoped>
.sheet,
.numbers {
  display: grid;
  gap: var(--tile-gap);
  grid-template-columns: minmax(0, 1fr);
  overflow-wrap: anywhere;
  font-variant-numeric: tabular-nums;
}
.numbers {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.sheet :deep(.panel) {
  min-width: 0;
  background: var(--surface);
  padding: var(--gap);
  border: 1px solid var(--edge);
  border-radius: var(--radius);
}
.sheet :deep(h3),
strong {
  font-size: 1.1em;
  font-weight: 700;
}
strong {
  display: block;
  color: var(--accent);
}
.overview strong {
  margin-top: 0.65rem;
}
.shift {
  padding-top: 0.8em;
  margin-top: 0.8em;
  border-top: 1px solid var(--edge);
}
.warn {
  color: var(--amber);
}
@media (min-width: 950px), print {
  .numbers {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}
</style>
