<script setup lang="ts">
import {
  inventory,
  inventoryCommand,
  recorded,
  type Branch,
  type Inventory,
  type InventoryCommand,
} from '@rackluno/shared'
import { ApiError, useAccess } from '../stores/access'

const emit = defineEmits<{
  alerts: [branchId: string, count: number | undefined]
}>()
const props = defineProps<{
  branch: Branch
}>()
const { live, tables, retry, error: connectionError } = useFloor(props.branch)
const route = useRoute()
const router = useRouter()
const tab = computed(() =>
  route.query.tab === 'suppliers'
    ? 'suppliers'
    : route.query.tab === 'expenses'
      ? 'expenses'
      : 'stock',
)
async function switchTab(next: 'stock' | 'expenses' | 'suppliers') {
  notice.value = error.value = ''
  await router.replace({
    path: '/inventory',
    query: next !== 'stock' ? { tab: next } : {},
  })
}
const access = useAccess()
const path =
  '/businesses/' +
  props.branch.businessId +
  '/branches/' +
  props.branch.id +
  '/inventory'
const pages = reactive({ stock: 1, expenses: 1 })
const data = ref<Inventory>()
const activeSuppliers = computed(
  () => data.value?.suppliers.filter((s) => !s.archived) ?? [],
)
const preferred = ref('')
const previousSupplier = ref<string | null>(null)
const supplierReason = ref('')
const delivery = ref('')
const adjustment = ref<HTMLFormElement>()
async function restock(id: string) {
  alertOnly.value = false
  select(id)
  await switchTab('stock')
  await nextTick()
  adjustment.value?.querySelector('input')?.focus()
  adjustment.value?.scrollIntoView({ block: 'nearest' })
}
const alertOnly = ref(false)
const alerts = computed(() =>
  (data.value?.items ?? [])
    .filter((item) => item.alert)
    .sort((a, b) => a.available - b.available),
)
const unavailable = computed(
  () => alerts.value.filter((item) => !item.available).length,
)
watch([data, live], () =>
  emit(
    'alerts',
    props.branch.id,
    live.value && data.value ? alerts.value.length : undefined,
  ),
)
const threshold = ref<number | ''>(5)
const previous = ref(5)
const loading = ref(false)
const busy = ref(false)
const error = ref('')
const notice = ref('')
const itemId = ref('')
const selected = computed(() =>
  data.value?.items.find((i) => i.id === itemId.value),
)
const direction = ref(1)
const units = ref(1)
const reason = ref('')
const amount = ref('')
const category = ref('')
const description = ref('')
const voidId = ref('')
const voidReason = ref('')
const today = () =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Manila' }).format(
    new Date(),
  )
const spentOn = ref(today())
const more = computed(() =>
  tab.value === 'stock' ? data.value?.moreStock : data.value?.moreExpenses,
)
let request = 0
let adjustmentKey = crypto.randomUUID()
let expenseKey = crypto.randomUUID()

async function load() {
  const current = ++request
  loading.value = true
  try {
    const result = inventory.parse(
      await access.floorRequest(
        path + '?stock=' + pages.stock + '&expenses=' + pages.expenses,
      ),
    )
    if (current === request) data.value = result
  } catch {
    if (current === request) data.value = undefined
  } finally {
    if (current === request) loading.value = false
  }
}
watch(tables, () => {
  if (!busy.value) void load()
})
function changePage(offset: number) {
  voidId.value = voidReason.value = ''
  if (tab.value === 'suppliers') return
  pages[tab.value] += offset
  void load()
}
function toggleAlerts() {
  alertOnly.value = !alertOnly.value
  select('')
}
function select(id: string) {
  itemId.value = id
  previousSupplier.value = selected.value?.supplierId ?? null
  preferred.value = previousSupplier.value ?? ''
  delivery.value = activeSuppliers.value.some((s) => s.id === preferred.value)
    ? preferred.value
    : ''
  supplierReason.value = ''
  previous.value = threshold.value = selected.value?.lowStockThreshold ?? 5
  units.value = 1
  direction.value = 1
  reason.value = error.value = notice.value = ''
  adjustmentKey = crypto.randomUUID()
}
function chooseExpense(id: string) {
  voidId.value = id
  voidReason.value = error.value = notice.value = ''
}
async function save(cmd: InventoryCommand) {
  if (busy.value || !live.value) return false
  notice.value = error.value = ''
  if (!inventoryCommand.safeParse(cmd).success) {
    error.value = 'Check the required fields and values.'
    return false
  }
  busy.value = true
  try {
    recorded.parse(await access.floorRequest(path, cmd))
    if (
      cmd.action === 'addSupplier' ||
      cmd.action === 'archiveSupplier' ||
      cmd.action === 'editSupplier'
    ) {
      notice.value = 'Supplier saved.'
    } else if (cmd.action === 'assignSupplier') {
      select('')
      notice.value = 'Preferred supplier updated.'
    } else if (cmd.action === 'threshold') {
      previous.value = cmd.threshold
      notice.value = 'Low-stock threshold saved.'
    } else if (cmd.action === 'adjust') {
      select('')
      pages.stock = 1
      notice.value = 'Stock adjusted.'
    } else if (cmd.action === 'expense') {
      category.value = description.value = amount.value = ''
      spentOn.value = today()
      expenseKey = crypto.randomUUID()
      pages.expenses = 1
      notice.value = 'Expense recorded.'
    } else {
      chooseExpense('')
      notice.value = 'Expense voided.'
    }
  } catch (e) {
    const status = e instanceof ApiError ? e.status : 0
    error.value =
      status === 409
        ? cmd.action === 'addSupplier' ||
          cmd.action === 'editSupplier' ||
          cmd.action === 'archiveSupplier'
          ? 'Supplier name already used or details changed. Close and review the directory.'
          : cmd.action === 'assignSupplier'
            ? 'Supplier changed. Select the product again.'
            : cmd.action === 'threshold'
              ? 'Threshold changed. Select the product again to review the new value.'
              : 'This change conflicts with the current records. Review the balance and history.'
        : status === 403 || status === 404
          ? 'Access unavailable. Refresh permissions.'
          : 'Save unconfirmed. Check the history before retrying.'
  } finally {
    await load()
    busy.value = false
  }
  return !error.value
}
</script>
<template>
  <section class="inventory" aria-labelledby="inventory-title">
    <div class="floor-head">
      <h2 id="inventory-title">Stock &amp; expenses</h2>
      <div class="tabs" role="group" aria-label="Branch records">
        <button
          :disabled="busy"
          :aria-pressed="tab === 'stock'"
          @click="switchTab('stock')"
        >
          <UIcon name="i-lucide-package" /> Stock
        </button>
        <button
          :disabled="busy"
          :aria-pressed="tab === 'expenses'"
          @click="switchTab('expenses')"
        >
          <UIcon name="i-lucide-receipt-text" /> Expenses
        </button>
        <button
          :disabled="busy"
          :aria-pressed="tab === 'suppliers'"
          @click="switchTab('suppliers')"
        >
          <UIcon name="i-lucide-truck" /> Suppliers
        </button>
      </div>
    </div>
    <p v-if="!live" role="alert">
      {{ connectionError || 'Connecting to branch…' }}
      <button @click="retry">Reconnect</button>
    </p>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-if="busy || (loading && !data) || notice" role="status">
      {{ busy ? 'Saving…' : loading && !data ? 'Loading…' : notice }}
    </p>
    <div v-if="live && !data && !loading" role="alert">
      Could not load branch records. <button @click="load">Retry</button>
    </div>
    <SupplierDirectory
      v-if="data && tab === 'suppliers'"
      :data="data"
      :disabled="busy || !live"
      :save="save"
      :error="error"
      @restock="restock"
    />
    <fieldset v-else-if="data && tab !== 'suppliers'" :disabled="busy || !live">
      <div class="sheet">
        <template v-if="tab === 'stock'">
          <div>
            <h3>On hand · {{ data.items.length }} products</h3>
            <p>
              Select a product to adjust its count or set its low-stock
              threshold.
            </p>
          </div>
          <p v-if="!data.items.length">
            Add items in Products to start tracking stock.
          </p>
          <div v-if="data.items.length" class="alert-summary ledger-row">
            <div role="status">
              <b>{{
                alerts.length
                  ? 'Stock alerts · ' + alerts.length
                  : 'No stock alerts'
              }}</b>
              <p>
                {{ alerts.length - unavailable }} low ·
                {{ unavailable }} unavailable
              </p>
            </div>
            <button
              type="button"
              :aria-pressed="alertOnly"
              @click="toggleAlerts"
            >
              {{ alertOnly ? 'All products' : 'Alerts only' }}
            </button>
          </div>
          <div class="products" v-if="data.items.length">
            <button
              v-for="item in alertOnly ? alerts : data.items"
              :key="item.id"
              class="stock-item"
              :class="{ depleted: !item.available }"
              :aria-pressed="item.id === itemId"
              @click="select(item.id)"
            >
              <span>{{ item.name }}</span>
              <small v-if="item.archived">Archived</small>
              <b
                v-else-if="item.alert"
                :class="item.available ? 'low' : 'empty-stock'"
                >{{ item.alert }}</b
              ><strong>{{ item.onHand + ' units on hand' }}</strong>
              <small
                >{{ item.available }} available ·
                {{ item.reserved }} reserved</small
              >
              <small v-if="!item.archived"
                >Alert at {{ item.lowStockThreshold }} or fewer</small
              >
              <small v-if="item.reserved > item.onHand" role="alert"
                >Short by {{ item.reserved - item.onHand }} units</small
              >
            </button>
          </div>
          <form
            v-if="selected"
            ref="adjustment"
            @submit.prevent="
              save({
                action: 'adjust',
                requestId: adjustmentKey,
                supplierId: direction > 0 && delivery ? delivery : undefined,
                itemId,
                delta: units * direction,
                reason,
              })
            "
          >
            <div class="ledger-row">
              <strong>Adjust {{ selected.name }}</strong
              ><button type="button" @click="select('')">Cancel</button>
            </div>
            <div class="tenders">
              <label
                >Change<select v-model.number="direction">
                  <option :value="1">Add units</option>
                  <option :value="-1">Remove units</option>
                </select></label
              >
              <label
                >Units<input
                  v-model.number="units"
                  type="number"
                  min="1"
                  max="1000000"
                  required
              /></label>
            </div>
            <label v-if="direction > 0 && (activeSuppliers.length || delivery)"
              >Delivery supplier<select v-model="delivery">
                <option value="">No supplier</option>
                <option v-for="s in activeSuppliers" :key="s.id" :value="s.id">
                  {{ s.name }}
                </option>
              </select></label
            >
            <label
              >Adjustment reason<input
                v-model.trim="reason"
                required
                maxlength="160"
            /></label>
            <p v-if="direction < 0 && units > selected.available" role="alert">
              Only {{ selected.available }} units are available to remove. Void
              reserved items on the bill first.
            </p>
            <p v-else>
              New balance · {{ selected.onHand + direction * units }}
            </p>
            <button
              class="primary"
              :disabled="
                !reason || (direction < 0 && units > selected.available)
              "
            >
              Save adjustment
            </button>
          </form>
          <form
            v-if="selected && !selected.archived && data.suppliers.length"
            class="threshold"
            @submit.prevent="
              save({
                action: 'assignSupplier',
                itemId,
                previous: previousSupplier,
                supplierId: preferred || null,
                reason: supplierReason,
              })
            "
          >
            <label
              >Preferred supplier<select v-model="preferred">
                <option value="">None</option>
                <option
                  v-for="s in data.suppliers"
                  :key="s.id"
                  :disabled="s.archived"
                  :value="s.id"
                >
                  {{ s.name }}{{ s.archived ? ' (archived)' : '' }}
                </option>
              </select></label
            >
            <label v-if="(preferred || null) !== previousSupplier"
              >Supplier change reason<input
                v-model.trim="supplierReason"
                maxlength="160"
                required
            /></label>
            <button
              :disabled="
                (preferred || null) === previousSupplier || !supplierReason
              "
            >
              Save preferred supplier
            </button>
          </form>
          <form
            v-if="selected && !selected.archived"
            class="threshold"
            @submit.prevent="
              threshold !== '' &&
              save({ action: 'threshold', itemId, previous, threshold })
            "
          >
            <h3>Low-stock alert · {{ selected.name }}</h3>
            <label
              >Alert at or below<input
                type="number"
                required
                min="0"
                max="1000000"
                step="1"
                v-model.number="threshold"
                aria-describedby="threshold-hint"
            /></label>
            <p id="threshold-hint">
              Available units exclude open orders. Set zero to alert only when
              none are available.
            </p>
            <button :disabled="threshold === '' || threshold === previous">
              Save threshold
            </button>
          </form>
        </template>
        <template v-else>
          <div>
            <h3>Record branch expense</h3>
            <p>Expenses are separate from the shift cash count.</p>
          </div>
          <form
            @submit.prevent="
              save({
                action: 'expense',
                requestId: expenseKey,
                category,
                description,
                spentOn,
                amount: centavos(amount),
              })
            "
          >
            <div class="tenders">
              <label
                >Expense date<input v-model="spentOn" type="date" required
              /></label>
              <label
                >Amount (PHP)<input
                  v-model="amount"
                  type="number"
                  min="0.01"
                  max="999999999.99"
                  step="0.01"
                  required
              /></label>
            </div>
            <label
              >Category<input
                v-model.trim="category"
                placeholder="Utilities"
                maxlength="50"
                required
            /></label>
            <label
              >Description<input
                v-model.trim="description"
                maxlength="160"
                required
            /></label>
            <button class="primary" :disabled="!category || !description">
              Record expense
            </button>
          </form>
        </template>
      </div>
      <div class="sheet history">
        <template v-if="tab === 'stock'">
          <h3>Movement history</h3>
          <p v-if="!data.movements.length">No stock movements on this page.</p>
          <article v-for="m in data.movements" :key="m.id" class="entry">
            <div class="ledger-row">
              <strong>{{ m.name }}</strong
              ><strong
                >{{ m.delta > 0 ? '+' : '' }}{{ m.delta }} ·
                {{ m.balance }} left</strong
              >
            </div>
            <p>{{ m.kind }} · {{ m.reason }}</p>
            <small v-if="m.supplierName">Supplier · {{ m.supplierName }}</small>
            <small v-if="m.receiptId">Receipt {{ m.receiptId }}</small>
            <small>{{ localStamp(m.at) }} · {{ m.actor }}</small>
          </article>
        </template>
        <template v-else>
          <h3>Expense history</h3>
          <p v-if="!data.expenses.length">No expenses on this page.</p>
          <article v-for="e in data.expenses" :key="e.id" class="entry">
            <div class="ledger-row">
              <strong>{{ e.category }}</strong
              ><strong>{{ php(e.amount) }}</strong>
            </div>
            <p>{{ e.description }}</p>
            <small>{{ e.spentOn }} · {{ e.actor }}</small>
            <p v-if="e.voidedAt">
              Voided · {{ e.voidReason }} · {{ e.approver }} ·
              {{ localStamp(e.voidedAt) }}
            </p>
            <form
              v-else-if="voidId === e.id"
              @submit.prevent="
                save({
                  action: 'voidExpense',
                  expenseId: e.id,
                  reason: voidReason,
                })
              "
            >
              <label
                >Void reason<input
                  v-model.trim="voidReason"
                  maxlength="160"
                  required
              /></label>
              <button :disabled="!voidReason">Confirm void</button>
              <button type="button" @click="chooseExpense('')">Cancel</button>
            </form>
            <button v-else class="void" @click="chooseExpense(e.id)">
              Void expense
            </button>
          </article>
        </template>
        <div v-if="pages[tab] > 1 || more" class="ledger-row">
          <button
            :disabled="pages[tab] === 1 || loading"
            @click="changePage(-1)"
          >
            Previous
          </button>
          <span>Page {{ pages[tab] }}</span>
          <button :disabled="!more || loading" @click="changePage(1)">
            Next
          </button>
        </div>
      </div>
    </fieldset>
  </section>
</template>
<style scoped>
.inventory,
.sheet,
.products,
fieldset {
  display: grid;
  gap: var(--tile-gap);
  min-width: 0;
}
fieldset {
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  align-items: start;
  gap: var(--gap);
}
.sheet {
  border-radius: var(--radius);
  background: var(--surface);
  padding: var(--pad);
  border: 1px solid var(--edge);
  box-shadow: var(--shadow);
  overflow-wrap: anywhere;
}
h3 {
  font-size: 1.15rem;
  font-weight: 700;
  letter-spacing: -0.02em;
}
.tabs {
  flex-wrap: wrap;
  display: flex;
  gap: 0.4rem;
}
.products {
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 9rem), 1fr));
  gap: 0.75rem;
}
form {
  padding: 0;
  gap: var(--tile-gap);
}
.alert-summary {
  background: var(--paper);
  border-radius: var(--radius);
  padding: 1rem;
  flex-wrap: wrap;
}
.low {
  color: var(--amber);
}
.empty-stock {
  color: var(--red);
}
.threshold,
.products + form {
  padding-top: var(--tile-gap);
  border-top: 1px solid var(--edge);
}
.history {
  gap: 0;
}
.history h3 {
  margin-bottom: 0.8rem;
}
.history .entry {
  border: 0;
  border-radius: 0;
  margin: 0;
  border-top: 1px solid var(--edge);
  padding: var(--tile-gap) 0;
  gap: 0.35rem;
}
.history .entry:last-child {
  padding-bottom: 0;
}
.history .entry .ledger-row strong:last-child {
  white-space: nowrap;
  color: var(--accent);
}
.void {
  justify-self: start;
  color: var(--red);
  margin-top: 0.3rem;
}
@media (max-width: 720px) {
  fieldset {
    grid-template-columns: minmax(0, 1fr);
  }
  .tabs {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 8rem), 1fr));
    width: 100%;
  }
  .tenders {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
