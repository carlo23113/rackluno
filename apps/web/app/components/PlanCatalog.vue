<script setup lang="ts">
import {
  feature,
  featureNames,
  savePlan,
  yearlyTotal,
  type Feature,
  type CatalogPlan,
} from '@rackluno/shared'
import { useAccess, ApiError } from '../stores/access'
import { php, centavos } from '../utils/pos'
defineProps<{ plans: CatalogPlan[]; busy: boolean }>()
const emit = defineEmits<{ saved: [] }>()
const access = useAccess()
const dialog = ref<HTMLDialogElement>()
const current = ref<CatalogPlan>()
const name = ref('')
const month = ref('')
const year = ref('')
const discount = ref(0)
const tables = ref<number | string>('')
const branches = ref<number | string>('')
const features = ref<Feature[]>([])
const reason = ref('')
const error = ref('')
const saving = ref(false)
const annual = computed(() =>
  yearlyTotal({ yearlyPrice: centavos(year.value), discount: discount.value }),
)
function open(plan?: CatalogPlan) {
  current.value = plan
  name.value = plan?.name ?? ''
  month.value = plan ? (plan.monthlyPrice / 100).toFixed(2) : ''
  year.value = plan ? (plan.yearlyPrice / 100).toFixed(2) : ''
  discount.value = plan?.discount ?? 0
  tables.value = plan?.tableLimit ?? ''
  branches.value = plan?.branchLimit ?? ''
  features.value = [...(plan?.features ?? feature.options)]
  reason.value = error.value = ''
  dialog.value?.showModal()
}
async function submit() {
  if (saving.value) return
  const p = current.value
  const input = savePlan.safeParse({
    existing: p ? { id: p.id, version: p.version } : undefined,
    name: name.value,
    monthlyPrice: centavos(month.value),
    yearlyPrice: centavos(year.value),
    discount: discount.value,
    branchLimit: branches.value === '' ? null : branches.value,
    tableLimit: tables.value === '' ? null : tables.value,
    features: features.value,
    reason: reason.value,
  })
  if (!input.success) {
    error.value =
      'Check prices, limits and discount. Use at most two decimal places for prices.'
    return
  }
  saving.value = true
  try {
    await access.floorRequest('/platform/plans', input.data)
    dialog.value?.close()
    emit('saved')
  } catch (e) {
    error.value =
      e instanceof ApiError && e.status === 409
        ? 'Check for duplicate names, newer edits or unfinished sessions, shifts and bookings before removing features.'
        : 'Could not save the plan. Check your connection and retry.'
  } finally {
    saving.value = false
  }
}
</script>
<template>
  <section>
    <div class="floor-head">
      <h3>Subscription plans</h3>
      <button class="primary" :disabled="busy" @click="open()">
        Create plan
      </button>
    </div>
    <div class="plans">
      <article v-for="p in plans" :key="p.id">
        <h3>{{ p.name }}</h3>
        <div>
          <strong>{{ php(p.monthlyPrice) }}</strong> / month
        </div>
        <div>
          {{ php(yearlyTotal(p)) }} / year
          <b v-if="p.discount">{{ p.discount }}% off</b>
        </div>
        <p>
          {{ p.tableLimit ?? 'Unlimited' }}
          {{ p.tableLimit === 1 ? 'table' : 'tables' }} ·
          {{ p.branchLimit ?? 'Unlimited' }}
          {{ p.branchLimit === 1 ? 'branch' : 'branches' }}
        </p>
        <ul>
          <li
            v-for="key in feature.options"
            :key="key"
            :class="{ included: p.features.includes(key) }"
          >
            <span>{{ p.features.includes(key) ? '✓' : '—' }}</span
            ><span class="sr-only">{{
              p.features.includes(key) ? 'Included' : 'Excluded'
            }}</span
            >{{ featureNames[key] }}
          </li>
        </ul>
        <button
          :disabled="busy"
          :aria-label="'Edit ' + p.name"
          @click="open(p)"
        >
          Edit plan
        </button>
      </article>
    </div>
    <dialog
      ref="dialog"
      aria-labelledby="plan-title"
      @cancel="saving && $event.preventDefault()"
    >
      <form @submit.prevent="submit">
        <div class="floor-head">
          <h2 id="plan-title">{{ current ? 'Edit plan' : 'Create plan' }}</h2>
          <button type="button" :disabled="saving" @click="dialog?.close()">
            Close
          </button>
        </div>
        <fieldset :disabled="saving">
          <label
            >Plan name<input required maxlength="80" v-model.trim="name"
          /></label>
          <div class="pair">
            <label
              >Monthly price (PHP)<input
                inputmode="decimal"
                required
                v-model.trim="month"
            /></label>
            <label
              >Yearly list price (PHP)<input
                inputmode="decimal"
                required
                v-model.trim="year"
            /></label>
            <label
              >Yearly discount (%)<input
                type="number"
                required
                min="0"
                max="100"
                v-model.number="discount"
            /></label>
            <output
              >After discount<strong>{{
                Number.isFinite(annual) ? php(annual) : '—'
              }}</strong></output
            >
            <label
              >Table limit<input
                type="number"
                min="1"
                v-model.number="tables"
                placeholder="Unlimited"
            /></label>
            <label
              >Branch limit<input
                type="number"
                min="1"
                v-model.number="branches"
                placeholder="Unlimited"
            /></label>
          </div>
          <p>
            Leave a limit blank for unlimited use. Active tables count across
            all branches.
          </p>
          <fieldset class="pair">
            <legend>Included features</legend>
            <label class="check" v-for="key in feature.options" :key="key"
              ><input type="checkbox" v-model="features" :value="key" />{{
                featureNames[key]
              }}</label
            >
          </fieldset>
          <p v-if="current">
            Changes affect all subscribers and future invoices. Existing
            invoices keep their original amounts.
          </p>
          <label
            >Reason<input required maxlength="160" v-model.trim="reason"
          /></label>
          <p v-if="error" role="alert">{{ error }}</p>
          <button class="primary">
            {{ saving ? 'Saving…' : 'Save plan' }}
          </button>
        </fieldset>
      </form>
    </dialog>
  </section>
</template>
<style scoped>
.plans,
.pair,
article {
  display: grid;
  gap: var(--tile-gap);
}
.plans {
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 18rem), 1fr));
  margin-top: var(--gap);
}
article,
dialog {
  background: var(--surface);
  border-radius: var(--radius);
  border: 1px solid var(--edge);
  color: var(--ink);
  box-shadow: var(--shadow);
}
article {
  padding: var(--pad);
  overflow-wrap: anywhere;
}
strong {
  font-size: 1.4rem;
}
p,
li {
  color: var(--muted);
  font-size: 0.9rem;
}
li {
  padding: 0.35rem 0;
  border-top: 1px solid var(--edge);
}
li span:first-child {
  display: inline-block;
  width: 1.6rem;
}
.included,
b {
  color: var(--accent);
  font-weight: 650;
}
dialog {
  width: min(94vw, 37rem);
  margin: auto;
  max-height: 92dvh;
  overflow: auto;
}
dialog::backdrop {
  background: #061e238c;
}
.pair {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  align-items: end;
}
output {
  display: grid;
  background: var(--tint);
  padding: 0.5rem;
  border-radius: 0.65rem;
  overflow-wrap: anywhere;
}
.check {
  flex-direction: row;
  align-items: center;
  min-height: 44px;
}
.check input {
  width: 1.2rem;
  height: 1.2rem;
  min-height: 0;
  accent-color: var(--accent);
  flex: none;
}
@media (max-width: 480px) {
  .pair {
    grid-template-columns: 1fr;
  }
}
</style>
