<script setup lang="ts">
import {
  inventory,
  inventoryCommand,
  recorded,
  type Branch,
  type FloorTable,
  type Inventory,
  type InventoryCommand,
} from '@rackluno/shared'
import { ApiError, useAccess } from '../stores/access'

const props = defineProps<{
  branch: Branch
  live: boolean
  tables: FloorTable[]
}>()
const emit = defineEmits<{ refresh: [] }>()
const access = useAccess()
const path =
  '/businesses/' +
  props.branch.businessId +
  '/branches/' +
  props.branch.id +
  '/inventory'
const dialog = ref<HTMLDialogElement>()
const tab = ref<'stock' | 'expenses'>('stock')
const pages = reactive({ stock: 1, expenses: 1 })
const data = ref<Inventory>()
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
watch(
  () => props.tables,
  () => {
    if (dialog.value?.open && !busy.value) void load()
  },
)
function open() {
  data.value = undefined
  notice.value = error.value = ''
  pages.stock = pages.expenses = 1
  tab.value = 'stock'
  dialog.value?.showModal()
  void load()
}
function changePage(offset: number) {
  pages[tab.value] += offset
  void load()
}
function select(id: string) {
  itemId.value = id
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
  if (busy.value || !props.live) return
  notice.value = error.value = ''
  if (!inventoryCommand.safeParse(cmd).success) {
    error.value = 'Check the date, amount and required fields.'
    return
  }
  busy.value = true
  try {
    recorded.parse(await access.floorRequest(path, cmd))
    if (cmd.action === 'adjust') {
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
        ? 'This change conflicts with the current records. Review the balance and history.'
        : status === 403 || status === 404
          ? 'Access unavailable. Refresh permissions.'
          : 'Save unconfirmed. Check the history before retrying.'
  } finally {
    await load()
    busy.value = false
    emit('refresh')
  }
}
</script>
<template>
  <button :disabled="!live" @click="open">
    <UIcon name="i-lucide-package" /> Stock & expenses
  </button>
  <dialog
    ref="dialog"
    class="pos inventory"
    aria-labelledby="inventory-title"
    @cancel="busy && $event.preventDefault()"
  >
    <div class="floor-head">
      <div>
        <p class="kicker">{{ branch.name }}</p>
        <h2 id="inventory-title">Stock & expenses</h2>
      </div>
      <button
        :disabled="busy"
        aria-label="Close stock and expenses"
        @click="dialog?.close()"
      >
        <UIcon name="i-lucide-x" />
      </button>
    </div>
    <p v-if="!live" role="alert">Waiting for connection.</p>
    <p v-if="error" role="alert">{{ error }}</p>
    <p role="status">
      {{ busy ? 'Saving…' : loading && !data ? 'Loading…' : notice }}
    </p>
    <div v-if="!data && !loading" role="alert">
      Could not load branch records. <button @click="load">Retry</button>
    </div>
    <fieldset v-if="data" :disabled="busy || !live">
      <div class="tenders">
        <button :aria-pressed="tab === 'stock'" @click="tab = 'stock'">
          <UIcon name="i-lucide-package" /> Stock
        </button>
        <button :aria-pressed="tab === 'expenses'" @click="tab = 'expenses'">
          <UIcon name="i-lucide-receipt-text" /> Expenses
        </button>
      </div>
      <template v-if="tab === 'stock'">
        <div>
          <h3>On hand</h3>
          <p>
            Choose an item to adjust its count. Open orders are deducted at
            checkout.
          </p>
        </div>
        <p v-if="!data.items.length">
          Add menu items in Register to start tracking stock.
        </p>
        <div class="tenders">
          <button
            v-for="item in data.items"
            :key="item.id"
            class="stock-item"
            :class="{ depleted: !item.onHand }"
            :aria-pressed="item.id === itemId"
            @click="select(item.id)"
          >
            <span>{{ item.name }}</span
            ><strong>{{
              item.onHand ? item.onHand + ' units' : 'Out of stock'
            }}</strong>
          </button>
        </div>
        <form
          v-if="selected"
          @submit.prevent="
            save({
              action: 'adjust',
              requestId: adjustmentKey,
              itemId,
              delta: units * direction,
              reason,
            })
          "
        >
          <strong>Adjust {{ selected.name }}</strong>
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
          <label
            >Adjustment reason<input
              v-model.trim="reason"
              required
              maxlength="160"
          /></label>
          <p v-if="selected.onHand + direction * units < 0" role="alert">
            Cannot remove more than the current balance.
          </p>
          <p v-else>New balance · {{ selected.onHand + direction * units }}</p>
          <button
            class="primary"
            :disabled="!reason || selected.onHand + direction * units < 0"
          >
            Save adjustment
          </button>
        </form>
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
          <small v-if="m.receiptId">Receipt {{ m.receiptId }}</small>
          <small>{{ localStamp(m.at) }} · {{ m.actor }}</small>
        </article>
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
          <button v-else @click="chooseExpense(e.id)">Void expense</button>
        </article>
      </template>
      <div v-if="pages[tab] > 1 || more" class="ledger-row">
        <button :disabled="pages[tab] === 1 || loading" @click="changePage(-1)">
          Previous
        </button>
        <span>Page {{ pages[tab] }}</span>
        <button :disabled="!more || loading" @click="changePage(1)">
          Next
        </button>
      </div>
    </fieldset>
  </dialog>
</template>
