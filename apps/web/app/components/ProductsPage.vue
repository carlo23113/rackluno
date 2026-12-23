<script setup lang="ts">
import {
  product,
  productCommand,
  productThumbnail,
  type ProductThumbnail,
  type Product,
  type Branch,
} from '@rackluno/shared'
import { ApiError, useAccess } from '../stores/access'
import ProductArt from './ProductArt.vue'
const props = defineProps<{ branch: Branch }>()
const access = useAccess()
const endpoint =
  '/businesses/' +
  props.branch.businessId +
  '/branches/' +
  props.branch.id +
  '/pos/products'
const tracked = computed(() => access.enabled('INVENTORY'))
const rows = ref<Product[]>([])
const archived = ref(false)
const category = ref('')
const search = ref('')
const categories = computed(() =>
  [...new Set(rows.value.map((p) => p.category))].sort(),
)
const visible = computed(() =>
  rows.value.filter(
    (p) =>
      p.archived === archived.value &&
      (!category.value || p.category === category.value) &&
      p.name.toLowerCase().includes(search.value.trim().toLowerCase()),
  ),
)
const loading = ref(true)
const saving = ref(false)
const error = ref('')
const notice = ref('')
async function load() {
  loading.value = true
  error.value = ''
  try {
    rows.value = product.array().parse(await access.floorRequest(endpoint))
    if (!categories.value.includes(category.value)) category.value = ''
  } catch {
    error.value = 'Could not load products. Check your connection and refresh.'
  } finally {
    loading.value = false
  }
}
function reconnect() {
  if (!loading.value && !saving.value) void load()
}
onMounted(() => {
  void load()
  window.addEventListener('online', reconnect)
})
onUnmounted(() => {
  window.removeEventListener('online', reconnect)
})
const dialog = ref<HTMLDialogElement>()
const selected = ref<Product>()
const mode = ref<
  'Add product' | 'Edit product' | 'Archive product' | 'Restore product'
>('Add product')
const editing = computed(
  () => mode.value === 'Add product' || mode.value === 'Edit product',
)
const name = ref('')
const group = ref('')
const price = ref('')
const purchaseCost = ref('')
function margin(price: number, cost: number) {
  return ((100 * (price - cost)) / price).toFixed(1) + '%'
}
const preview = computed(() => {
  const sale = centavos(price.value)
  const cost = centavos(purchaseCost.value)
  if (!Number.isSafeInteger(sale) || sale <= 0 || !Number.isSafeInteger(cost))
    return
  return { profit: sale - cost, margin: margin(sale, cost) }
})
const opening = ref(0)
const reason = ref('')
const issue = ref('')
const thumbnail = ref<ProductThumbnail>('auto')
const labels: Record<ProductThumbnail, string> = {
  auto: 'Auto',
  food: 'Food',
  drink: 'Drinks',
  snacks: 'Snacks',
  water: 'Water',
  coffee: 'Coffee',
  beer: 'Beer',
  item: 'Other',
}
function open(action: typeof mode.value, p?: Product) {
  mode.value = action
  selected.value = p
  name.value = p?.name ?? ''
  price.value = p ? (p.price / 100).toFixed(2) : ''
  purchaseCost.value =
    p?.purchaseCost == null ? '' : (p.purchaseCost / 100).toFixed(2)
  group.value = p?.category || category.value || 'General'
  opening.value = 0
  issue.value = reason.value = notice.value = ''
  thumbnail.value = p?.thumbnail ?? 'auto'
  nextTick(() => dialog.value?.showModal())
}
async function save() {
  if (saving.value) return
  const p = selected.value
  const details = {
    thumbnail: thumbnail.value,
    name: name.value,
    price: centavos(price.value),
    purchaseCost:
      purchaseCost.value === '' ? null : centavos(purchaseCost.value),
    category: group.value,
  }
  const target = p && { itemId: p.id, version: p.version, reason: reason.value }
  const command = productCommand.safeParse(
    !p
      ? {
          action: 'menu',
          ...details,
          openingStock: tracked.value ? opening.value : undefined,
        }
      : editing.value
        ? {
            action: 'editProduct',
            ...target,
            ...details,
          }
        : { action: 'archiveProduct', ...target, archived: !p.archived },
  )
  if (!command.success) {
    issue.value = 'Check the required fields, price and quantity.'
    return
  }
  saving.value = true
  issue.value = ''
  try {
    await access.floorRequest(endpoint, command.data)
    dialog.value?.close()
    notice.value = editing.value
      ? p
        ? 'Product updated.'
        : 'Product added.'
      : p?.archived
        ? 'Product restored.'
        : 'Product archived.'
    if (editing.value || p?.archived) {
      archived.value = false
      category.value = search.value = ''
    }
    await load()
  } catch (e) {
    const status = e instanceof ApiError ? e.status : 0
    issue.value =
      status === 409
        ? 'Name already used or product changed. Close and refresh before trying again.'
        : status === 403
          ? 'You cannot manage products for this branch.'
          : status === 400
            ? 'Check the product details and try again.'
            : 'Save unconfirmed. Close and refresh to check before retrying.'
  } finally {
    saving.value = false
  }
}
</script>
<template>
  <section class="floor product-page">
    <div class="floor-head">
      <div>
        <h2>Products</h2>
        <small>Manage the sales menu for {{ branch.name }}.</small>
      </div>
      <div class="commands">
        <button :disabled="loading || saving" @click="load">
          <UIcon name="i-lucide-refresh-cw" />Refresh
        </button>
        <button
          class="primary"
          :disabled="saving || loading || !!error"
          @click="open('Add product')"
        >
          <UIcon name="i-lucide-plus" />Add product
        </button>
      </div>
    </div>
    <p v-if="notice" role="status">{{ notice }}</p>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-else-if="loading" role="status">Loading products…</p>
    <template v-else>
      <div class="product-tools">
        <div class="switcher">
          <button
            v-for="a in [false, true]"
            :key="String(a)"
            :aria-pressed="archived === a"
            @click="archived = a"
          >
            {{ a ? 'Archived' : 'Active' }} ·
            {{ rows.filter((p) => p.archived === a).length }}
          </button>
        </div>
        <label
          >Search products<input
            type="search"
            v-model="search"
            placeholder="Find a product"
        /></label>
        <label
          >Category<select v-model="category">
            <option value="">All categories</option>
            <option v-for="c in categories" :key="c">{{ c }}</option>
          </select></label
        >
      </div>
      <div v-if="!visible.length" class="empty">
        <p>
          {{
            search || category
              ? 'No matching products.'
              : archived
                ? 'No archived products.'
                : 'Add a product to start your sales menu.'
          }}
        </p>
        <button v-if="search || category" @click="search = category = ''">
          Clear filters
        </button>
      </div>
      <div class="product-list">
        <article v-for="p in visible" :key="p.id" :aria-label="p.name">
          <ProductArt
            :name="p.name"
            :thumbnail="p.thumbnail"
            :category="p.category"
          />
          <small>{{ p.category }}</small>
          <h3>{{ p.name }}</h3>
          <div class="ledger-row">
            <strong>{{ php(p.price) }}</strong
            ><small v-if="tracked">{{ p.available }} available</small>
          </div>
          <small v-if="p.purchaseCost === null">Purchase cost not set</small>
          <template v-else>
            <small>Cost {{ php(p.purchaseCost) }} per unit</small>
            <small :class="{ loss: p.purchaseCost > p.price }"
              >Gross profit {{ php(p.price - p.purchaseCost) }} ·
              {{ margin(p.price, p.purchaseCost) }} margin</small
            >
          </template>
          <small v-if="tracked && p.reserved"
            >{{ p.reserved }} reserved · {{ p.onHand }} on hand</small
          >
          <div class="product-actions">
            <button v-if="p.archived" @click="open('Restore product', p)">
              <UIcon name="i-lucide-archive-restore" />Restore
            </button>
            <template v-else>
              <button @click="open('Edit product', p)">
                <UIcon name="i-lucide-pencil" />Edit
              </button>
              <button @click="open('Archive product', p)">
                <UIcon name="i-lucide-archive" />Archive
              </button>
            </template>
          </div>
        </article>
      </div>
    </template>
    <dialog
      ref="dialog"
      aria-labelledby="product-title"
      @cancel="saving && $event.preventDefault()"
    >
      <form @submit.prevent="save">
        <h3 id="product-title">{{ mode }}</h3>
        <fieldset :disabled="saving">
          <template v-if="editing">
            <label
              >Product name<input
                v-model="name"
                maxlength="60"
                required
                autofocus
            /></label>
            <label
              >Category<input
                v-model="group"
                list="product-categories"
                maxlength="40"
                required
            /></label>
            <datalist id="product-categories">
              <option v-for="c in categories" :key="c" :value="c" />
            </datalist>
            <label
              >Unit price (PHP)<input
                v-model="price"
                type="number"
                min="0.01"
                max="1000000"
                step="0.01"
                required
            /></label>
            <label
              >Unit purchase cost (PHP)<input
                v-model="purchaseCost"
                type="number"
                min="0"
                max="1000000"
                step="0.01"
                placeholder="Optional"
                aria-describedby="purchase-hint"
            /></label>
            <small id="purchase-hint"
              >Leave blank to use the report estimate. Changes apply to new
              orders only.</small
            >
            <p
              v-if="preview"
              role="status"
              :class="{ loss: preview.profit < 0 }"
            >
              Gross profit {{ php(preview.profit) }} per unit ·
              {{ preview.margin }} margin
            </p>
            <label v-if="tracked && !selected"
              >Opening stock<input
                v-model.number="opening"
                type="number"
                min="0"
                max="1000000"
                required
            /></label>
            <fieldset class="thumbnails">
              <legend>Thumbnail</legend>
              <label v-for="choice in productThumbnail.options" :key="choice">
                <input
                  type="radio"
                  name="thumbnail"
                  v-model="thumbnail"
                  :value="choice"
                />
                <ProductArt
                  :name="name"
                  :category="group"
                  :thumbnail="choice"
                />
                {{ labels[choice] }}
              </label>
            </fieldset>
          </template>
          <p v-else>
            <strong>{{ selected?.name }}</strong>
            {{
              selected?.archived
                ? 'will return to the sales menu.'
                : 'will be hidden from new sales. Existing orders and stock will be kept.'
            }}
          </p>
          <label v-if="selected"
            >Reason<input v-model="reason" required maxlength="160"
          /></label>
          <p v-if="issue" role="alert">{{ issue }}</p>
          <div class="commands">
            <button type="button" @click="dialog?.close()">Cancel</button
            ><button class="primary">
              {{ saving ? 'Saving…' : editing ? 'Save product' : mode }}
            </button>
          </div>
        </fieldset>
      </form>
    </dialog>
  </section>
</template>
<style scoped>
.loss {
  color: var(--red);
}
.product-tools,
.product-list,
article,
form,
fieldset {
  display: grid;
  gap: var(--gap);
  min-width: 0;
}
.product-tools,
.product-list {
  margin-top: var(--gap);
}
.product-tools,
article {
  padding: 1rem;
  border-radius: var(--radius);
  background: var(--surface);
  border: 1px solid var(--edge);
  box-shadow: var(--shadow);
}
.product-tools {
  align-items: end;
  grid-template-columns: auto minmax(10rem, 1fr) minmax(9rem, 16rem);
}
.switcher,
.product-actions {
  display: flex;
  gap: 0.5rem;
  flex-wrap: wrap;
  align-items: center;
}
.switcher button,
.product-actions button {
  flex: auto;
  padding-inline: 0.65rem;
}
.switcher [aria-pressed='true'] {
  background: var(--tint);
  color: var(--accent);
  border-color: var(--accent);
}
.product-list {
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 16rem), 1fr));
}
article {
  gap: 0.4rem;
  overflow-wrap: anywhere;
  grid-template-rows: auto auto 1fr auto auto;
}
article strong {
  color: var(--accent);
}
.product-actions {
  border-top: 1px solid var(--edge);
  padding-top: 0.85rem;
  margin-top: 0.5rem;
}
h3 {
  font-size: 1.12rem;
  font-weight: 750;
}
.thumbnails {
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 0.4rem;
}
.thumbnails legend {
  font-weight: 650;
  margin-bottom: 0.4rem;
}
.thumbnails label {
  position: relative;
  display: grid;
  gap: 0.25rem;
  justify-items: stretch;
  text-align: center;
  cursor: pointer;
  min-width: 0;
  padding: 0.25rem;
  border: 1px solid var(--edge);
  border-radius: var(--control-radius);
  font-size: 0.78rem;
}
.thumbnails label:has(:checked) {
  border-color: var(--accent);
  box-shadow: inset 0 0 0 1px var(--accent);
  color: var(--accent);
  background: var(--tint);
}
.thumbnails label:has(:focus-visible) {
  outline: 3px solid var(--focus);
  outline-offset: 2px;
}
.thumbnails input {
  position: absolute;
  opacity: 0;
  inset: 0;
  height: 100%;
  cursor: pointer;
}
.thumbnails :deep(.product-art) {
  margin: 0;
}
.thumbnails :deep(svg) {
  height: 2.6rem;
}
@media (max-width: 360px) {
  .thumbnails {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
form .commands {
  justify-content: flex-end;
}
@media (max-width: 800px) {
  .product-tools {
    grid-template-columns: 1fr;
  }
}
</style>
