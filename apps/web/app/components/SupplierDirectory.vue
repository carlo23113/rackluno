<script setup lang="ts">
import type { Inventory, InventoryCommand, Supplier } from '@rackluno/shared'
const props = defineProps<{
  data: Inventory
  disabled: boolean
  save: (cmd: InventoryCommand) => Promise<boolean>
  error: string
}>()
defineEmits<{ restock: [id: string] }>()
const query = ref('')
const archived = ref(false)
const visible = computed(() => {
  const term = query.value.trim().toLowerCase()
  const groups = new Map<string, Inventory['items']>()
  for (const item of props.data.items) {
    if (!item.supplierId || item.archived) continue
    const list = groups.get(item.supplierId) ?? []
    list.push(item)
    groups.set(item.supplierId, list)
  }
  return props.data.suppliers
    .filter((s) => s.archived === archived.value)
    .map((s) => {
      const products = groups.get(s.id) ?? []
      return { s, products, alerts: products.filter((p) => p.alert) }
    })
    .filter(({ s, products }) =>
      [
        s.name,
        s.contact,
        s.phone,
        s.email,
        ...products.map((p) => p.name),
      ].some((value) => value.toLowerCase().includes(term)),
    )
})
const dialog = ref<HTMLDialogElement>()
const selected = ref<Supplier>()
const toggle = ref(false)
const form = reactive({
  name: '',
  contact: '',
  phone: '',
  email: '',
  address: '',
  notes: '',
  reason: '',
})
const attempted = ref(false)
const title = computed(() =>
  !selected.value
    ? 'Add supplier'
    : !toggle.value
      ? 'Edit supplier'
      : selected.value.archived
        ? 'Restore supplier'
        : 'Archive supplier',
)
function open(s?: Supplier, archive = false) {
  selected.value = s
  toggle.value = archive
  attempted.value = false
  Object.assign(form, {
    name: s?.name ?? '',
    contact: s?.contact ?? '',
    phone: s?.phone ?? '',
    email: s?.email ?? '',
    address: s?.address ?? '',
    notes: s?.notes ?? '',
    reason: '',
  })
  nextTick(() => dialog.value?.showModal())
}
async function submit() {
  const s = selected.value
  attempted.value = true
  const ok = await props.save(
    !s
      ? { action: 'addSupplier', ...form }
      : toggle.value
        ? {
            action: 'archiveSupplier',
            supplierId: s.id,
            version: s.version,
            archived: !s.archived,
            reason: form.reason,
          }
        : {
            action: 'editSupplier',
            supplierId: s.id,
            version: s.version,
            ...form,
          },
  )
  if (ok) {
    dialog.value?.close()
    query.value = ''
    if (!s || s.archived) archived.value = false
  }
}
</script>
<template>
  <section class="directory" aria-label="Supplier directory">
    <div class="ledger-row">
      <div>
        <h3>Supplier directory</h3>
        <p>Set a preferred supplier on each product in Stock.</p>
      </div>
      <button class="primary" :disabled="disabled" @click="open()">
        Add supplier
      </button>
    </div>
    <div class="ledger-row">
      <label
        >Search suppliers<input
          type="search"
          v-model="query"
          placeholder="Name, contact or product"
      /></label>
      <label
        >Supplier status<select v-model="archived">
          <option :value="false">Active</option>
          <option :value="true">Archived</option>
        </select></label
      >
    </div>
    <p v-if="!visible.length" role="status">
      {{
        query
          ? 'No matching suppliers.'
          : archived
            ? 'No archived suppliers.'
            : 'No suppliers yet. Add your first supplier to track deliveries.'
      }}
    </p>
    <div class="cards">
      <article
        v-for="{ s, products, alerts } in visible"
        :key="s.id"
        :aria-label="s.name"
      >
        <h3>{{ s.name }}</h3>
        <p v-if="s.contact">{{ s.contact }}</p>
        <a v-if="s.phone" :href="'tel:' + s.phone">{{ s.phone }}</a>
        <a v-if="s.email" :href="'mailto:' + s.email">{{ s.email }}</a>
        <p v-if="s.address">{{ s.address }}</p>
        <p v-if="s.notes">{{ s.notes }}</p>
        <details v-if="products.length" :open="!!alerts.length && !archived">
          <summary>
            {{ products.length }} linked · {{ alerts.length }} stock alerts
          </summary>
          <div v-for="item in products" :key="item.id" class="ledger-row">
            <span
              >{{ item.name }} · {{ item.available }} available
              <b v-if="item.alert">{{ item.alert }}</b></span
            >
            <button
              v-if="!archived"
              :disabled="disabled"
              :aria-label="'Restock ' + item.name"
              @click="$emit('restock', item.id)"
            >
              Restock
            </button>
          </div>
        </details>
        <p v-else>No linked products</p>
        <div class="actions">
          <button v-if="!archived" :disabled="disabled" @click="open(s)">
            Edit
          </button>
          <button :disabled="disabled" @click="open(s, true)">
            {{ archived ? 'Restore' : 'Archive' }}
          </button>
        </div>
      </article>
    </div>
    <dialog
      ref="dialog"
      aria-labelledby="supplier-heading"
      @cancel="disabled && $event.preventDefault()"
    >
      <form @submit.prevent="submit">
        <h3 id="supplier-heading">{{ title }}</h3>
        <fieldset :disabled="disabled">
          <template v-if="!toggle">
            <label
              >Supplier name<input
                v-model.trim="form.name"
                maxlength="100"
                required
                autofocus
            /></label>
            <label
              >Contact person<input v-model.trim="form.contact" maxlength="100"
            /></label>
            <label
              >Phone<input v-model.trim="form.phone" type="tel" maxlength="40"
            /></label>
            <label
              >Email<input
                v-model.trim="form.email"
                type="email"
                maxlength="254"
            /></label>
            <label
              >Address<input v-model.trim="form.address" maxlength="240"
            /></label>
            <label
              >Notes<input
                v-model.trim="form.notes"
                maxlength="500"
                placeholder="Delivery days or minimum order"
            /></label>
          </template>
          <p v-else>
            {{ selected?.name }}
            {{
              archived
                ? 'will be available for new deliveries.'
                : 'will be hidden from new deliveries. Product links and history are kept.'
            }}
          </p>
          <label
            >Reason<input v-model.trim="form.reason" required maxlength="160"
          /></label>
          <p v-if="attempted && error" role="alert">{{ error }}</p>
          <button class="primary">
            {{ toggle ? title : 'Save supplier' }}
          </button>
        </fieldset>
        <button type="button" @click="dialog?.close()">Cancel</button>
      </form>
    </dialog>
  </section>
</template>
<style scoped>
.directory,
.cards,
article,
form,
fieldset {
  display: grid;
  gap: var(--tile-gap);
  min-width: 0;
}
.cards {
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 20rem), 1fr));
  align-items: start;
}
article,
dialog {
  background: var(--surface);
  color: var(--ink);
  border: 1px solid var(--edge);
  border-radius: var(--radius);
  padding: var(--pad);
  box-shadow: var(--shadow);
  overflow-wrap: anywhere;
}
article {
  gap: 0.6rem;
}
h3 {
  font-size: 1.15rem;
  font-weight: 700;
}
.ledger-row,
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.6rem;
}
.ledger-row > label {
  flex: 1 1 13rem;
  min-width: 0;
}
details .ledger-row {
  padding-top: 0.6rem;
}
a {
  color: var(--accent);
  text-decoration: underline;
}
b {
  color: var(--amber);
}
summary {
  cursor: pointer;
  padding: 0.65rem 0;
}
dialog {
  margin: auto;
  width: min(30rem, 94vw);
  max-height: 90dvh;
  overflow: auto;
}
</style>
