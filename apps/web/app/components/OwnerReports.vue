<script setup lang="ts">
import {
  report,
  reportQuery,
  type Report,
  type ReportQuery,
} from '@rackluno/shared'
import ReportExports from './ReportExports.vue'
import { useAccess, ApiError } from '../stores/access'
const props = defineProps<{ businessId: string }>()
const access = useAccess()
const date = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Manila' })
const today = date.format(new Date())
const from = ref(date.format(new Date(Date.now() - 29 * 86400000)))
const to = ref(today)
const interval = ref<ReportQuery['interval']>('daily')
const branch = ref('')
const closing = ref(false)
const cost = ref(0)
const result = shallowRef<Report>()
const changed = computed(() => {
  const query = result.value?.query
  return (
    !query ||
    (query.branchId ?? '') !== branch.value ||
    query.from !== from.value ||
    query.to !== to.value ||
    query.interval !== interval.value ||
    query.costPercent !== cost.value
  )
})
const busy = ref(false)
const error = ref('')
let generation = 0
async function load() {
  const current = ++generation
  error.value = ''
  result.value = undefined
  const params = new URLSearchParams({
    from: from.value,
    to: to.value,
    interval: interval.value,
    costPercent: String(cost.value),
  })
  if (branch.value) params.set('branchId', branch.value)
  if (!reportQuery.safeParse(Object.fromEntries(params)).success) {
    busy.value = false
    error.value =
      'Choose up to 366 consecutive days and a whole percentage from 0 to 100.'
    return
  }
  busy.value = true
  try {
    const response = await access.floorRequest(
      '/businesses/' + props.businessId + '/reports?' + params,
    )
    if (current === generation) result.value = report.parse(response)
  } catch (e) {
    if (current === generation)
      error.value =
        e instanceof ApiError && e.status === 403
          ? 'Access unavailable. Refresh permissions.'
          : 'Could not load the report. Check your dates and connection, then run again.'
  } finally {
    if (current === generation) busy.value = false
  }
}
onMounted(load)
watch(
  () => access.branches,
  () => {
    if (!access.branches.length) {
      generation++
      result.value = undefined
      busy.value = false
      return
    }
    if (!access.branches.some((b) => b.id === branch.value)) branch.value = ''
    void load()
  },
)
const occupancy = (bps: number | null) =>
  bps === null ? 'No capacity' : (bps / 100).toFixed(2) + '%'
const hours = (ms: number) => Number((ms / 3600000).toFixed(2))
const clock = (h: number) => String(h).padStart(2, '0') + ':00'
const peak = computed(() => {
  const rows = result.value?.hours ?? []
  const max = Math.max(...rows.map((h) => h.activeMs))
  return max
    ? rows
        .filter((h) => h.activeMs === max)
        .map((h) => clock(h.hour))
        .join(', ')
    : 'No active play'
})
const totals = computed(() => result.value?.totals)
const check = computed(() => result.value?.reconciliation)
</script>
<template>
  <div class="reports" :aria-busy="busy">
    <div class="report-head">
      <h2>Business reports</h2>
      <div class="switcher" role="group" aria-label="Report type">
        <button :aria-pressed="!closing" @click="closing = false">
          Overview
        </button>
        <button :aria-pressed="closing" @click="closing = true">
          Daily closing
        </button>
      </div>
    </div>
    <LazyDailyClosing
      v-if="closing"
      :business-id="businessId"
      :initial-branch="branch"
    />
    <template v-else>
      <form class="panel filters" @submit.prevent="load">
        <label
          >Report branch<select v-model="branch">
            <option value="">All accessible branches</option>
            <option v-for="b in access.branches" :key="b.id" :value="b.id">
              {{ b.name }}
            </option>
          </select></label
        >
        <label
          >From<input
            v-model="from"
            type="date"
            required
            min="2000-01-01"
            :max="today"
        /></label>
        <label
          >Through<input
            v-model="to"
            type="date"
            required
            :min="from"
            :max="today"
        /></label>
        <label
          >Interval<select v-model="interval">
            <option value="daily">Daily</option>
            <option value="weekly">Weekly</option>
            <option value="monthly">Monthly</option>
          </select></label
        >
        <label
          >Fallback product cost (%)<input
            v-model.number="cost"
            type="number"
            required
            min="0"
            max="100"
            step="1"
        /></label>
        <button class="primary" :disabled="busy">Run report</button>
      </form>
      <p v-if="busy" role="status">Loading report…</p>
      <p v-if="error" role="alert">{{ error }}</p>
      <template v-if="result && totals && check">
        <p role="status">
          {{
            result.query.branchId
              ? result.branches[0]?.branch
              : 'All accessible branches'
          }}
          · {{ result.query.from }} to {{ result.query.to }} ·
          {{ result.query.interval }} · As of
          {{ localStamp(result.generatedAt) }} Manila
        </p>
        <ReportExports
          :data="result"
          :business="access.membership?.name ?? ''"
          :changed="changed"
        />
        <p
          v-if="
            !totals.sales &&
            !totals.refunds &&
            !totals.expenses &&
            !totals.activeMs
          "
        >
          No sales, refunds, expenses or play in this period.
        </p>
        <div class="metrics">
          <div
            v-for="(value, label) in {
              'Net sales': php(totals.net),
              Expenses: php(totals.expenses),
              'Estimated profit': php(totals.profit),
              Occupancy: occupancy(totals.occupancyBps),
            }"
            :key="label"
            class="panel"
          >
            <p>{{ label }}</p>
            <strong>{{ value }}</strong>
          </div>
        </div>
        <section class="panel">
          <h3>Sales and profit · PHP</h3>
          <ReportChart
            :labels="result.trend.map((t) => t.start)"
            :series="[
              { name: 'Net sales', data: result.trend.map((t) => t.net / 100) },
              {
                name: 'Estimated profit',
                data: result.trend.map((t) => t.profit / 100),
              },
              {
                name: 'Expenses',
                data: result.trend.map((t) => t.expenses / 100),
              },
            ]"
          />
          <p>
            Product costs {{ php(totals.productCost) }} · Recorded
            {{ php(totals.recordedCost) }} · Estimated
            {{ php(totals.estimatedCost) }}
          </p>
          <p>
            {{ totals.fallbackUnits }} net units had no recorded cost. The
            {{ result.query.costPercent }}% fallback applies only to those
            sales. Refunds reverse the original costs.
          </p>
          <p>
            Estimated profit deducts product costs and recorded expenses.
            Exclude purchases already covered by unit costs from expenses.
          </p>
          <details>
            <summary>Period breakdown</summary>
            <ReportGrid
              title="Trends"
              :columns="[
                'Dates',
                'Gross',
                'Refunds',
                'Net sales',
                'Product costs',
                'Expenses',
                'Est. profit',
                'Occupancy',
              ]"
              :rows="
                result.trend.map((t) => [
                  t.start === t.end ? t.start : t.start + ' – ' + t.end,
                  php(t.gross),
                  php(t.returned),
                  php(t.net),
                  php(t.productCost),
                  php(t.expenses),
                  php(t.profit),
                  occupancy(t.occupancyBps),
                ])
              "
            />
          </details>
        </section>
        <ReportGrid
          title="Branch comparison"
          :columns="[
            'Branch',
            'Net sales',
            'Tables',
            'Products',
            'Product costs',
            'Expenses',
            'Est. profit',
            'Occupancy',
          ]"
          :rows="
            result.branches.map((b) => [
              b.branch,
              php(b.net),
              php(b.tableRevenue),
              php(b.productRevenue),
              php(b.productCost),
              php(b.expenses),
              php(b.profit),
              occupancy(b.occupancyBps),
            ])
          "
        />
        <section class="panel">
          <h3>Settlement reconciliation</h3>
          <p>
            {{ totals.sales }} sales · {{ php(totals.gross) }} gross less
            {{ totals.refunds }} refunds · {{ php(totals.returned) }} returned
          </p>
          <p>
            {{ php(totals.tableRevenue) }} table fees +
            {{ php(totals.productRevenue) }} products ·
            {{ php(check.paymentNet) }} net payments
          </p>
          <p
            v-if="check.mismatches || check.difference || check.itemDifference"
            role="alert"
          >
            {{ check.mismatches }} receipts need review. Payment difference
            {{ php(check.difference) }} · Item difference
            {{ php(check.itemDifference) }}
          </p>
          <strong v-else>{{
            totals.sales + totals.refunds
              ? 'Payments and items match settled receipts.'
              : 'No settlements or refunds.'
          }}</strong>
          <ReportGrid
            title="Payments"
            :columns="['Method', 'Gross', 'Returned', 'Net']"
            :rows="
              result.payments.map((p) => [
                methodNames[p.method],
                php(p.gross),
                php(p.returned),
                php(p.net),
              ])
            "
          />
        </section>
        <section class="panel">
          <h3>Peak hours · {{ peak }}</h3>
          <p>
            {{ hours(totals.activeMs) }} active table hours out of
            {{ hours(totals.capacityMs) }} possible. Occupancy uses all current
            tables around the clock, including maintenance capacity. Pauses and
            time awaiting payment are excluded from play.
          </p>
          <ReportChart
            hours
            :labels="result.hours.map((h) => clock(h.hour))"
            :series="[
              {
                name: 'Active table hours',
                data: result.hours.map((h) => hours(h.activeMs)),
              },
            ]"
          />
          <details>
            <summary>Hourly breakdown</summary>
            <ReportGrid
              title="Table use"
              :columns="['Manila time', 'Active hours']"
              :rows="
                result.hours.map((h) => [clock(h.hour), hours(h.activeMs)])
              "
            />
          </details>
        </section>
        <ReportGrid
          title="Table revenue"
          :columns="[
            'Table at checkout',
            'Branch',
            'Sales',
            'Refunds',
            'Net fees',
          ]"
          :rows="
            result.tables.map((t) => [
              t.name,
              t.branch,
              t.sales,
              t.refunds,
              php(t.net),
            ])
          "
        />
        <ReportGrid
          title="Top products"
          :columns="[
            'Product',
            'Branch',
            'Net units',
            'Net sales',
            'Product costs',
            'Gross profit',
            'Net units estimated',
          ]"
          :rows="
            result.products.map((p) => [
              p.name,
              p.branch,
              p.units,
              php(p.net),
              php(p.cost),
              php(p.grossProfit),
              p.fallbackUnits,
            ])
          "
        />
        <ReportGrid
          title="Expenses by category"
          :columns="['Category', 'Entries', 'Amount']"
          :rows="result.categories.map((c) => [c.name, c.count, php(c.amount)])"
        />
        <ReportGrid
          title="Employee activity"
          :columns="[
            'Employee',
            'Starts',
            'Orders',
            'Sales',
            'Voids',
            'Refunds',
            'Adjustments',
            'Expenses',
          ]"
          :rows="
            result.employees.map((e) => [
              e.email,
              e.starts,
              e.orders,
              e.sales,
              e.voids,
              e.refunds,
              e.adjustments,
              e.expenses,
            ])
          "
        />
      </template>
    </template>
  </div>
</template>
<style scoped>
.report-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--tile-gap);
}
.reports,
.metrics,
.filters {
  display: grid;
  gap: var(--gap);
  grid-template-columns: minmax(0, 1fr);
}
.filters,
.metrics {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  align-items: end;
}
@media (min-width: 760px) {
  .metrics {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
  .filters {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
@media (min-width: 1210px) {
  .filters {
    grid-template-columns: minmax(0, 1.55fr) repeat(2, 1.18fr) 1fr 1fr auto;
  }
}
@media (max-width: 540px) {
  .filters {
    grid-template-columns: 1fr;
  }
  .metrics {
    gap: 0.65rem;
  }
  .metrics .panel {
    padding: 0.85rem;
  }
  .metrics .panel strong {
    font-size: 1.2rem;
  }
}

.panel {
  background: var(--surface);
  border: 1px solid var(--edge);
  border-radius: var(--radius);
  padding: var(--gap);
  min-width: 0;
}
.panel .panel {
  padding: 0;
  margin-top: 1rem;
  border: 0;
}
.reports :deep(h3),
strong {
  font-size: 1.2rem;
  font-weight: 700;
  overflow-wrap: anywhere;
}
.metrics strong {
  color: var(--accent);
  font-size: 1.55rem;
  font-variant-numeric: tabular-nums;
}
summary {
  cursor: pointer;
  font-weight: 650;
  padding-block: 0.85rem;
  color: var(--accent);
}
</style>
