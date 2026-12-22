<script setup lang="ts">
import {
  feature,
  featureNames,
  savePlan,
  yearlyTotal,
  type Feature,
  type CatalogPlan,
  type Tenant,
} from '@rackluno/shared'
import { useAccess, ApiError } from '../stores/access'
import { php, centavos } from '../utils/pos'
const props = defineProps<{
  plans: CatalogPlan[]
  busy: boolean
  tenants: Tenant[]
}>()
defineExpose({ open })
const assigned = computed(() => {
  const counts = new Map<string, number>()
  for (const t of props.tenants)
    if (t.planId) counts.set(t.planId, (counts.get(t.planId) ?? 0) + 1)
  return counts
})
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
    <div v-if="!plans.length" class="surface blank">
      <UIcon name="i-lucide-layers" /><strong>No plans yet</strong>
      <p>Create a plan to start assigning subscriptions.</p>
    </div>
    <div class="plans">
      <article class="surface" v-for="p in plans" :key="p.id">
        <div class="title">
          <span class="mark"><UIcon name="i-lucide-layers" /></span>
          <div>
            <h2>{{ p.name }}</h2>
            <small
              >{{ assigned.get(p.id) ?? 0 }}
              {{ assigned.get(p.id) === 1 ? 'tenant' : 'tenants' }}</small
            >
          </div>
        </div>
        <div class="price">
          <strong>{{ php(p.monthlyPrice) }}</strong> / month
        </div>
        <div class="annual">
          {{ php(yearlyTotal(p)) }} / year
          <b v-if="p.discount">{{ p.discount }}% off</b>
        </div>
        <div class="limits">
          <div>
            <small>Tables</small
            ><strong>{{ p.tableLimit ?? 'Unlimited' }}</strong>
          </div>
          <div>
            <small>Branches</small
            ><strong>{{ p.branchLimit ?? 'Unlimited' }}</strong>
          </div>
        </div>
        <ul>
          <li
            v-for="key in feature.options"
            :key="key"
            :class="{ included: p.features.includes(key) }"
          >
            <UIcon
              :name="
                p.features.includes(key)
                  ? 'i-lucide-circle-check'
                  : 'i-lucide-minus'
              "
            />
            <span class="sr-only">{{
              p.features.includes(key) ? 'Included' : 'Excluded'
            }}</span>
            {{ featureNames[key] }}
          </li>
        </ul>
        <button
          :disabled="busy"
          :aria-label="'Edit ' + p.name"
          @click="open(p)"
        >
          <UIcon name="i-lucide-pencil" />Edit plan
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
.pair {
  display: grid;
  gap: var(--tile-gap);
}
.plans {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
article {
  display: flex;
  flex-direction: column;
  padding: var(--pad);
  --tone: var(--accent);
}
article:nth-child(3n + 2) {
  --tone: var(--blue);
}
article:nth-child(3n) {
  --tone: var(--amber);
}
.title {
  display: flex;
  align-items: center;
  gap: 0.85rem;
  margin-bottom: 1.25rem;
}
.title h2 {
  font-size: 1.3rem;
}
.mark {
  display: grid;
  place-items: center;
  flex: none;
  width: 3rem;
  height: 3rem;
  border-radius: 0.85rem;
  background: color-mix(in srgb, var(--tone) 11%, var(--surface));
  color: var(--tone);
}
.mark .iconify {
  width: 1.45rem;
  height: 1.45rem;
}
.price,
.annual {
  color: var(--muted);
  font-size: 0.9rem;
}
.price {
  margin-top: auto;
}
.price strong {
  font-size: clamp(1.65rem, 2.3vw, 2.1rem);
  letter-spacing: -0.045em;
  color: var(--ink);
}
.annual b {
  background: var(--tint);
  color: var(--accent);
  border-radius: 2rem;
  padding: 0.25rem 0.5rem;
  font-size: 0.76rem;
}
.limits {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  padding: 1rem 0;
  background: var(--soft);
  border-radius: 0.75rem;
  margin: 1.25rem 0 0.75rem;
}
.limits div {
  padding-inline: 1rem;
  display: grid;
  gap: 0.15rem;
}
.limits div + div {
  border-left: 1px solid var(--edge);
}
ul {
  margin-bottom: 1rem;
}
li {
  display: flex;
  gap: 0.65rem;
  align-items: center;
  color: var(--muted);
  padding: 0.45rem 0;
  font-size: 0.92rem;
}
li.included {
  color: var(--ink);
}
.included .iconify {
  color: var(--accent);
}
article button {
  color: var(--tone);
  background: color-mix(in srgb, var(--tone) 7%, var(--surface));
  border-color: color-mix(in srgb, var(--tone) 23%, var(--surface));
}
.plans .surface {
  background: linear-gradient(
    to bottom,
    color-mix(in srgb, var(--tone) 6%, var(--surface)),
    var(--surface) 10rem
  );
}
.plans .mark {
  background: var(--surface);
  border: 1px solid color-mix(in srgb, var(--tone) 23%, var(--surface));
  box-shadow: var(--shadow);
}

.platform dialog {
  width: min(94vw, 38rem);
}
.pair {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  align-items: end;
}
output {
  display: grid;
  background: var(--tint);
  color: var(--accent);
  padding: 0.6rem;
  border-radius: 0.65rem;
  font-size: 0.8rem;
}
output strong {
  font-size: 1.13rem;
}
legend {
  font-weight: 650;
  margin-bottom: 0.7rem;
}
.check {
  flex-direction: row;
  align-items: center;
  padding: 0.6rem 0.75rem;
  min-height: 44px;
  border-radius: 0.65rem;
  border: 1px solid var(--edge);
  cursor: pointer;
}
.check:has(:checked) {
  background: var(--tint);
  border-color: transparent;
  color: var(--accent);
}
.check input {
  width: 1.15rem;
  height: 1.15rem;
  min-height: 0;
  accent-color: var(--accent);
  flex: none;
}
@container portal (max-width: 850px) {
  .plans {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@container portal (max-width: 600px) {
  .plans {
    grid-template-columns: minmax(0, 1fr);
  }
}
@media (max-width: 480px) {
  .pair {
    grid-template-columns: 1fr;
  }
}
</style>
