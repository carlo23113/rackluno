<script setup lang="ts">
import {
  receiptHistory,
  receipt,
  tender,
  type ReceiptHistory,
  type Receipt,
  type Branch,
} from '@rackluno/shared'
import { ApiError, useAccess } from '../stores/access'

const props = defineProps<{ branch: Branch; manage: boolean }>()
const access = useAccess()
const endpoint = `/businesses/${props.branch.businessId}/branches/${props.branch.id}/pos/receipts`
const empty = { search: '', from: '', to: '', method: '', status: '', kind: '' }
const filters = reactive({ ...empty })
const applied = ref({ ...empty })
const changed = computed(() =>
  Object.entries(applied.value).some(
    ([key, value]) => filters[key as keyof typeof empty] !== value,
  ),
)
type Cursor = { before: string; beforeId: string }
const pages = ref<Cursor[]>([])
const results = shallowRef<ReceiptHistory>()
const heading = ref<HTMLElement>()
const busy = ref(false)
const error = ref('')
const modal = ref<HTMLDialogElement>()
const selected = ref('')
const sale = shallowRef<Receipt>()
const detailError = ref('')

function message(e: unknown) {
  if (e instanceof ApiError) {
    if ([402, 403].includes(e.status))
      return 'Receipt access unavailable. Refresh your permissions.'
    if (e.status === 404) return 'Receipt unavailable. Refresh sales history.'
  }
  return 'Could not load sales data. Check your connection and retry.'
}

async function load(cursors: Cursor[] = [], focus = false) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  results.value = undefined
  pages.value = cursors
  const params = new URLSearchParams(cursors.at(-1))
  for (const [key, value] of Object.entries(applied.value)) {
    if (value.trim()) params.set(key, value.trim())
  }
  try {
    results.value = receiptHistory.parse(
      await access.floorRequest(endpoint + '?' + params),
    )
    if (focus) {
      await nextTick()
      heading.value?.focus()
    }
  } catch (e) {
    error.value = message(e)
  } finally {
    busy.value = false
  }
}
function apply(reset = false) {
  if (reset) Object.assign(filters, empty)
  applied.value = { ...filters }
  void load()
}
function older() {
  const last = results.value?.receipts.at(-1)
  if (last)
    void load(
      [...pages.value, { before: last.issuedAt, beforeId: last.id }],
      true,
    )
}
let request = 0
async function openReceipt(id: string) {
  const current = ++request
  selected.value = id
  sale.value = undefined
  detailError.value = ''
  if (!modal.value?.open) modal.value?.showModal()
  try {
    const detail = receipt.parse(await access.floorRequest(endpoint + '/' + id))
    if (current === request) sale.value = detail
  } catch (e) {
    if (current === request) detailError.value = message(e)
  }
}
function clearReceipt() {
  request++
  selected.value = ''
  sale.value = undefined
}
function printReceipt() {
  window.print()
}
function reconnect() {
  if (selected.value) void openReceipt(selected.value)
  void load(pages.value)
}
onMounted(() => {
  void load()
  window.addEventListener('online', reconnect)
})
onUnmounted(() => window.removeEventListener('online', reconnect))
</script>

<template>
  <section class="floor history" aria-label="Sales history">
    <div class="floor-head">
      <div>
        <h2>Sales history</h2>
        <p>
          {{ manage ? 'All cashiers' : 'Your receipts' }} · {{ branch.name }} ·
          Manila time
        </p>
      </div>
      <button :disabled="busy || changed" @click="load()">
        <UIcon name="i-lucide-refresh-cw" />Refresh
      </button>
    </div>
    <form class="panel" role="search" @submit.prevent="apply()">
      <fieldset :disabled="busy">
        <label class="lookup"
          >Find a sale
          <input
            v-model="filters.search"
            type="search"
            maxlength="120"
            placeholder="Receipt ID, table or cashier"
          />
        </label>
        <label
          >Sold from<input
            v-model="filters.from"
            type="date"
            min="2000-01-01"
            :max="filters.to || '2099-12-31'"
        /></label>
        <label
          >Sold through<input
            v-model="filters.to"
            type="date"
            :min="filters.from || '2000-01-01'"
            max="2099-12-31"
        /></label>
        <label
          >Payment method<select v-model="filters.method">
            <option value="">All methods</option>
            <option
              v-for="method in tender.options"
              :key="method"
              :value="method"
            >
              {{ methodNames[method] }}
            </option>
          </select></label
        >
        <label
          >Sale type<select v-model="filters.kind">
            <option value="">All sales</option>
            <option value="table">Table</option>
            <option value="counter">Counter</option>
          </select></label
        >
        <label
          >Status<select v-model="filters.status">
            <option value="">Any status</option>
            <option value="paid">Paid</option>
            <option value="refunded">Refunded</option>
          </select></label
        >
        <div class="actions">
          <button type="button" @click="apply(true)">Clear</button>
          <button type="submit" class="primary">
            <UIcon name="i-lucide-search" />Search
          </button>
        </div>
      </fieldset>
    </form>
    <p v-if="busy" role="status">Loading receipts…</p>
    <div v-else-if="error" role="alert">
      {{ error }}<button @click="load(pages)">Retry</button>
    </div>
    <template v-else-if="results">
      <div class="floor-head">
        <h3 ref="heading" tabindex="-1">
          Receipts · Page {{ pages.length + 1 }}
        </h3>
        <p role="status">
          {{
            changed
              ? 'Select Search to apply your changes.'
              : 'Newest first · Original sale amounts'
          }}
        </p>
      </div>
      <p v-if="!results.receipts.length" role="status">
        No receipts found. Try another search or clear the filters.
      </p>
      <button
        v-for="row in results.receipts"
        :key="row.id"
        class="transaction"
        @click="openReceipt(row.id)"
      >
        <span
          ><strong>{{ row.tableName }}</strong
          ><small>{{ localStamp(row.issuedAt) }}</small></span
        >
        <span
          ><span>{{ row.cashier }}</span
          ><small>{{ row.id }}</small></span
        >
        <span
          ><strong :class="{ refunded: row.refundedAt }">{{
            row.refundedAt ? 'Refunded' : 'Paid'
          }}</strong>
          <small>{{
            row.methods.map((m) => methodNames[m]).join(' + ') || 'No payment'
          }}</small>
        </span>
        <span class="amount"
          >{{ php(row.total) }}<UIcon name="i-lucide-chevron-right"
        /></span>
      </button>
      <div v-if="pages.length || results.more" class="actions">
        <button
          :disabled="changed || !pages.length"
          @click="load(pages.slice(0, -1), true)"
        >
          Newer receipts
        </button>
        <button :disabled="changed || !results.more" @click="older">
          Older receipts
        </button>
      </div>
    </template>
    <dialog ref="modal" class="pos" aria-label="Receipt" @close="clearReceipt">
      <div class="floor-head">
        <h2>Receipt</h2>
        <button aria-label="Close receipt" @click="modal?.close()">
          <UIcon name="i-lucide-x" />
        </button>
      </div>
      <div v-if="detailError" role="alert">
        {{ detailError }}<button @click="openReceipt(selected)">Retry</button>
      </div>
      <div v-else-if="sale" class="pos-stack">
        <SaleReceipt :sale="sale" />
        <button class="primary" @click="printReceipt">
          <UIcon name="i-lucide-printer" />Print receipt
        </button>
      </div>
      <p v-else role="status">Loading receipt…</p>
    </dialog>
    <Teleport to="body"
      ><div v-if="sale" class="print-copy"><SaleReceipt :sale="sale" /></div
    ></Teleport>
  </section>
</template>

<style scoped>
.history {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--tile-gap);
  overflow-wrap: anywhere;
}
.panel {
  background: var(--surface);
  border: 1px solid var(--edge);
  border-radius: var(--radius);
}
fieldset {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  align-items: end;
  gap: var(--tile-gap);
}
.lookup {
  grid-column: span 2;
}
.actions {
  flex-wrap: wrap;
}
.actions button {
  flex: auto;
}
input,
select {
  min-width: 0;
  width: 100%;
}
.transaction {
  display: grid;
  grid-template-columns: 1fr 2fr 1fr auto;
  padding: var(--tile-gap);
  text-align: left;
  background: var(--surface);
  border-radius: var(--radius);
}
.transaction > span {
  display: grid;
  gap: 0.25rem;
  min-width: 0;
}
.transaction .amount {
  display: flex;
  align-items: center;
  justify-content: end;
  font-variant-numeric: tabular-nums;
}
.transaction strong {
  color: var(--accent);
}
.transaction .refunded {
  color: var(--amber);
}
small {
  font-size: 0.8rem;
  font-weight: 500;
  color: var(--muted);
}
@media (max-width: 1100px) {
  fieldset,
  .transaction {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (max-width: 560px) {
  fieldset {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.75rem;
  }
  input,
  select {
    padding-inline: 0.4rem;
  }
  .transaction {
    grid-template-columns: minmax(0, 1fr);
  }
  .actions {
    grid-column: 1 / -1;
  }
  .actions button {
    flex: 1;
  }
  .transaction .amount {
    justify-content: space-between;
  }
}
@media (max-width: 410px) {
  fieldset {
    grid-template-columns: minmax(0, 1fr);
  }
  .lookup {
    grid-column: auto;
  }
}
</style>
