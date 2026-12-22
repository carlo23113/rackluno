<script setup lang="ts">
import ProductArt from './ProductArt.vue'
import { useAccess } from '../stores/access'
const access = useAccess()
const tracked = computed(() => access.enabled('INVENTORY'))
import type { Branch, PosCommand, Tender } from '@rackluno/shared'
import { itemTotal } from '@rackluno/billing'
import CashierPos from './CashierPos.vue'
const props = defineProps<{ branch: Branch; manage: boolean }>()
const { tables, live, display, retry, error } = useFloor(props.branch)
const panel = ref<InstanceType<typeof CashierPos>>()
const state = computed(() => panel.value?.state)
const shift = computed(() => state.value?.shift)
const open = computed(() => !!shift.value && !shift.value.closedAt)
const search = ref('')
const category = ref('')
const categories = computed(() =>
  [...new Set(state.value?.menu.map((i) => i.category))].sort(),
)
watch(categories, (values) => {
  if (!values.includes(category.value)) category.value = ''
})
const session = ref('')
const occupied = computed(() => tables.value.filter((t) => t.play))
const table = computed(() =>
  occupied.value.find((t) => t.play?.id === session.value),
)
const stopped = computed(
  () => table.value?.play?.status === 'Awaiting settlement',
)
const draft = ref<Record<string, number>>({})
const key = ref(crypto.randomUUID())
const products = computed(() => {
  const ordered = new Map<string, number>()
  for (const line of table.value?.play?.items ?? [])
    ordered.set(line.itemId, (ordered.get(line.itemId) ?? 0) + line.quantity)
  return (state.value?.menu ?? []).map((item) => ({
    ...item,
    quantity: draft.value[item.id] ?? 0,
    available: !tracked.value ? 99 : item.onHand - (ordered.get(item.id) ?? 0),
  }))
})
const matches = computed(() =>
  products.value.filter(
    (item) =>
      (!category.value || item.category === category.value) &&
      item.name.toLowerCase().includes(search.value.trim().toLowerCase()),
  ),
)
const cart = computed(() => products.value.filter((item) => item.quantity > 0))
const items = computed(() =>
  cart.value.map(({ id, quantity }) => ({ itemId: id, quantity })),
)
const due = computed(() => itemTotal(cart.value))
const shortage = computed(() =>
  cart.value.some((item) => item.quantity > item.available),
)
const blocked = computed(
  () => !!session.value && (!table.value || stopped.value),
)
function add(id: string, quantity: number) {
  menuChanged.value = false
  draft.value[id] = quantity + 1
}
function full(item: (typeof products.value)[number]) {
  return (
    item.quantity >= Math.min(99, item.available) ||
    (!item.quantity && cart.value.length >= 100)
  )
}
const menuChanged = ref(false)
watch(
  () => state.value?.menu,
  (menu, previous) => {
    if (!menu || !previous) return
    const versions = new Map(menu.map((item) => [item.id, item.version]))
    if (
      previous.some(
        (item) =>
          draft.value[item.id] && versions.get(item.id) !== item.version,
      )
    ) {
      clear()
      menuChanged.value = true
    }
  },
)
function clear() {
  menuChanged.value = false
  draft.value = {}
  key.value = crypto.randomUUID()
}
watch(session, clear)
async function submit(cmd: PosCommand) {
  if (await panel.value?.command(cmd)) {
    if (
      cmd.action === 'counter' ||
      cmd.action === 'basket' ||
      cmd.action === 'checkout'
    )
      clear()
    if (cmd.action === 'checkout') session.value = ''
  }
}
function sendOrder() {
  const t = table.value
  if (!t?.play || blocked.value || shortage.value) return
  void submit({
    action: 'basket',
    tableId: t.id,
    sessionId: t.play.id,
    version: t.version,
    items: items.value,
  })
}
function pay(payments: { method: Tender; amount: number }[]) {
  if (!shift.value || !open.value || session.value) return
  void submit({
    action: 'counter',
    items: items.value,
    checkoutKey: key.value,
    shiftId: shift.value.id,
    payments,
  })
}
</script>
<template>
  <section class="floor">
    <div class="floor-head">
      <h2>Point of sale</h2>
      <div class="controls">
        <span v-if="state" class="shift" :class="{ open }">{{
          open ? 'Shift open' : 'Shift closed'
        }}</span>
        <button :disabled="!live || panel?.busy" @click="panel?.open()">
          <UIcon name="i-lucide-receipt" />Register
        </button>
      </div>
    </div>
    <p v-if="!live" role="alert">
      {{ error || 'Connecting to the floor…' }}
      <button @click="retry">Reconnect</button>
    </p>
    <p v-if="panel?.registerError" role="alert">
      Register unavailable. <button @click="panel?.load()">Retry</button>
    </p>
    <p v-else-if="!state" role="status">Loading products…</p>
    <p v-if="panel?.error" role="alert">{{ panel.error }}</p>
    <p v-else-if="panel?.busy || panel?.notice" role="status">
      {{ panel.busy ? 'Saving…' : panel.notice }}
    </p>
    <p v-if="menuChanged" role="alert">
      A product in your cart changed. The draft was cleared. Review the menu
      before adding items again.
    </p>
    <fieldset
      v-if="state"
      class="desk"
      :disabled="!live || panel?.busy || panel?.registerError"
    >
      <section class="catalog">
        <div class="controls">
          <label
            >Sale for<select v-model="session" :disabled="!!cart.length">
              <option value="">Counter sale</option>
              <option v-if="session && !table" :value="session">
                Session unavailable
              </option>
              <option
                v-for="t in occupied"
                :key="t.play!.id"
                :value="t.play!.id"
              >
                {{ t.name }} · {{ t.play!.status }}
              </option>
            </select></label
          >
          <label v-if="categories.length > 1"
            >Category<select v-model="category">
              <option value="">All categories</option>
              <option v-for="c in categories" :key="c">{{ c }}</option>
            </select></label
          >
          <label
            >Search products<input
              type="search"
              v-model="search"
              placeholder="Find food or drinks"
          /></label>
        </div>
        <p v-if="blocked">
          {{
            table
              ? 'Play has ended. Review the bill for checkout.'
              : 'Session unavailable. Check recent receipts.'
          }}
        </p>
        <p v-else-if="!products.length">
          No products yet. A manager can add items in Products.
        </p>
        <p v-else-if="!matches.length">No matching products.</p>
        <div v-else class="products">
          <button
            v-for="item in matches"
            :key="item.id"
            :disabled="full(item)"
            :aria-label="'Add ' + item.name"
            @click="add(item.id, item.quantity)"
          >
            <span class="ledger-row"
              ><small>{{
                !tracked
                  ? 'Available'
                  : item.available > 0
                    ? item.available + ' available'
                    : 'Out of stock'
              }}</small
              ><UIcon name="i-lucide-plus"
            /></span>
            <ProductArt
              :name="item.name"
              :category="item.category"
              :thumbnail="item.thumbnail"
            />
            <strong>{{ item.name }}</strong>
            <span class="price">{{ php(item.price) }}</span>
          </button>
        </div>
      </section>
      <aside class="pos-stack">
        <h3>
          <UIcon name="i-lucide-shopping-cart" />{{
            table?.name || (session ? 'Table bill' : 'Counter sale')
          }}
        </h3>
        <template v-if="cart.length">
          <div v-for="line in cart" :key="line.id" class="line">
            <div class="ledger-row">
              <strong>{{ line.name }}</strong
              >{{ php(line.price * line.quantity) }}
            </div>
            <div class="controls">
              <button
                :aria-label="'Decrease ' + line.name"
                @click="draft[line.id] = line.quantity - 1"
              >
                <UIcon name="i-lucide-minus" />
              </button>
              <strong>{{ line.quantity }}</strong>
              <button
                :disabled="full(line) || blocked"
                :aria-label="'Increase ' + line.name"
                @click="draft[line.id] = line.quantity + 1"
              >
                <UIcon name="i-lucide-plus" />
              </button>
              <small>× {{ php(line.price) }}</small>
            </div>
          </div>
          <button @click="clear">Clear cart</button>
          <p v-if="shortage" role="alert">
            Insufficient stock. Reduce the quantity or restock.
          </p>
          <strong class="ledger-row grand"
            ><span>{{ session ? 'New items' : 'Amount due' }}</span
            >{{ php(due) }}</strong
          >
          <button
            v-if="session"
            class="primary"
            :disabled="blocked || shortage"
            @click="sendOrder"
          >
            Add to bill
          </button>
          <PaymentPanel
            v-else-if="open"
            :key="key"
            :due="due"
            :shortage="shortage"
            @pay="pay"
          />
        </template>
        <p v-else-if="!session" class="cart-empty">
          <UIcon name="i-lucide-shopping-basket" />Select a product to start a
          sale.
        </p>
        <button v-if="!session && !open" class="primary" @click="panel?.open()">
          Open a shift to sell
        </button>
        <SessionBill
          v-if="table?.play && (!stopped || !cart.length)"
          :key="table.play.id + ':' + table.version"
          :table="table"
          :play="table.play"
          :state="state"
          :fee="display(table).fee"
          :manage="manage"
          :staff="false"
          grid
          @register="panel?.open()"
          @command="submit"
        />
      </aside>
    </fieldset>
    <CashierPos
      ref="panel"
      page
      :branch="branch"
      :tables="tables"
      :live="live"
      :manage="manage"
      :staff="false"
      :display="display"
      @refresh="retry"
    />
  </section>
</template>
<style scoped>
.desk {
  display: grid;
  grid-template-columns: minmax(0, 1.7fr) minmax(21rem, 1fr);
  gap: var(--gap);
  align-items: start;
  margin-top: var(--gap);
}
.controls,
h3 {
  display: flex;
  align-items: center;
  gap: 0.65rem;
  flex-wrap: wrap;
}
.controls label {
  flex: 1 1 11rem;
  min-width: 0;
}
.shift {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  background: var(--soft);
  border: 1px solid var(--edge);
  padding: 0.4rem 0.7rem;
  border-radius: 2rem;
}
.shift:before {
  content: '';
  background: currentColor;
  width: 0.42rem;
  height: 0.42rem;
  border-radius: 50%;
}
.shift.open {
  background: var(--tint);
  border-color: transparent;
  color: var(--accent);
}
.shift,
small {
  color: var(--muted);
  font-weight: 500;
  font-size: 0.85rem;
}
.catalog {
  min-width: 0;
  display: grid;
  gap: var(--gap);
}
.products {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 10rem), 1fr));
  gap: 0.8rem;
}
.products button,
aside {
  padding: var(--tile-gap);
  background: var(--surface);
  border: 1px solid var(--edge);
  box-shadow: var(--shadow);
  border-radius: var(--radius);
  overflow-wrap: anywhere;
}
.products button {
  display: grid;
  text-align: left;
  align-content: start;
  justify-content: stretch;
  gap: 0.35rem;
}
.products button strong {
  margin-top: 0.35rem;
  font-size: 1.04rem;
}
.price,
h3 .iconify,
.products .iconify {
  color: var(--accent);
}
.products .iconify {
  background-color: var(--accent);
  font-size: 1.3rem;
}
.line {
  display: grid;
  gap: 0.5rem;
}
.line button {
  padding: 0.5rem;
  min-width: 46px;
}
h3 {
  font-size: 1.2rem;
  font-weight: 700;
}
@media (max-width: 720px) {
  .desk {
    grid-template-columns: minmax(0, 1fr);
  }
  .products {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    grid-auto-rows: max-content;
    max-height: 40vh;
    overflow: auto;
  }
  .products button {
    padding: 0.75rem;
  }
  .products button strong {
    margin-top: 0.35rem;
  }
}
</style>
