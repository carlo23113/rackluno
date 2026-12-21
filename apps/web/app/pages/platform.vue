<script setup lang="ts">
import {
  catalogPlan,
  yearlyTotal,
  type CatalogPlan,
  platformCommand,
  tenants,
  states,
  type Tenant,
  type PlatformCommand,
} from '@rackluno/shared'
import { useAccess, ApiError } from '../stores/access'
import { php, localStamp } from '../utils/pos'

defineOptions({ name: 'PlatformPortal' })
const access = useAccess()
const showPlans = ref(false)
const plans = ref<CatalogPlan[]>([])
const rows = ref<Tenant[]>([])
const busy = ref(false)
const error = ref('')
const notice = ref('')
const query = ref('')
const filter = ref('')
const selected = ref('')
const visible = computed(() =>
  rows.value.filter(
    (t) =>
      (!filter.value || t.subscriptionStatus === filter.value) &&
      [t.name, ...t.owners, t.plan]
        .join(' ')
        .toLowerCase()
        .includes(query.value.trim().toLowerCase()),
  ),
)
const current = computed(
  () => visible.value.find((t) => t.id === selected.value) ?? visible.value[0],
)
const active = computed(() =>
  rows.value.filter((t) => t.subscriptionStatus === 'ACTIVE'),
)
const monthly = computed(() =>
  Math.round(
    active.value.reduce(
      (sum, t) => sum + (t.amount ?? 0) * (t.cycle === 'YEARLY' ? 1 : 12),
      0,
    ) / 12,
  ),
)
const invoices = computed(() => rows.value.flatMap((t) => t.invoices))
const open = computed(() => invoices.value.filter((i) => i.status === 'OPEN'))
const today = () =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Manila' }).format(
    new Date(),
  )
const canIssue = computed(() => {
  const t = current.value
  return (
    t?.subscriptionStatus === 'ACTIVE' &&
    !!t.amount &&
    !t.invoices.some((i) => i.due === t.nextBill && i.status !== 'VOID')
  )
})
function planSaved() {
  notice.value = 'Plan saved.'
  void refresh()
}
async function refresh() {
  if (busy.value || !access.user?.platformOwner) return
  busy.value = true
  error.value = ''
  try {
    const [businesses, catalog] = await Promise.all([
      access.floorRequest('/platform'),
      access.floorRequest('/platform/plans'),
    ])
    plans.value = catalogPlan.array().parse(catalog)
    rows.value = tenants.parse(businesses)
  } catch (e) {
    if (e instanceof ApiError && e.status === 403) {
      rows.value = []
      plans.value = []
    }
    error.value = 'Could not load tenants. Refresh permissions and retry.'
  } finally {
    busy.value = false
  }
}
watch(
  () => access.user,
  (user) => {
    if (user?.platformOwner) void refresh()
    else {
      rows.value = []
      if (user) void navigateTo('/', { replace: true })
    }
  },
  { immediate: true },
)
onMounted(() => {
  if (!access.user) void access.reload()
  window.addEventListener('online', refresh)
})
onUnmounted(() => window.removeEventListener('online', refresh))

const titles = {
  CREATE: 'Create tenant',
  SUBSCRIBE: 'Save subscription',
  ISSUE: 'Issue invoice',
  PAY: 'Record payment',
  VOID: 'Void invoice',
}
const dialog = ref<HTMLDialogElement>()
const action = ref<PlatformCommand['action']>('CREATE')
const target = ref<Tenant>()
const invoice = ref<Tenant['invoices'][number]>()
const formError = ref('')
const name = ref('')
const email = ref('')
const password = ref('')
const reason = ref('')
const planId = ref('')
const chosen = computed(() => plans.value.find((p) => p.id === planId.value))
const cycle = ref<Tenant['cycle']>('MONTHLY')
const due = ref('')
const state = ref<Tenant['subscriptionStatus']>('ACTIVE')
function edit(
  kind: PlatformCommand['action'],
  bill?: Tenant['invoices'][number],
) {
  action.value = kind
  invoice.value = bill
  const t = kind === 'CREATE' ? undefined : current.value
  target.value = t
  state.value =
    t && t.subscriptionStatus !== 'UNASSIGNED' ? t.subscriptionStatus : 'ACTIVE'
  planId.value = t?.planId ?? ''
  cycle.value = t?.cycle ?? 'MONTHLY'
  due.value = t?.nextBill ?? today()
  name.value =
    email.value =
    password.value =
    reason.value =
    formError.value =
    notice.value =
      ''
  dialog.value?.showModal()
}
async function save() {
  if (busy.value) return
  const t = target.value
  const base = { action: action.value, reason: reason.value }
  const data = t
    ? {
        ...base,
        businessId: t.id,
        subscriptionVersion: t.subscriptionVersion,
        ...(action.value === 'SUBSCRIBE'
          ? {
              planId: planId.value,
              planVersion: chosen.value?.version,
              cycle: cycle.value,
              subscriptionStatus: state.value,
              nextBill: due.value,
            }
          : invoice.value
            ? { invoiceId: invoice.value.id }
            : {}),
      }
    : {
        ...base,
        name: name.value,
        email: email.value,
        password: password.value,
      }
  busy.value = true
  try {
    await access.floorRequest('/platform', platformCommand.parse(data))
    dialog.value?.close()
    notice.value =
      'Saved. ' +
      (action.value === 'PAY'
        ? 'Review the next billing date before issuing another invoice.'
        : '')
    query.value = filter.value = ''
    selected.value = t?.id ?? ''
  } catch (e) {
    formError.value =
      e instanceof ApiError && e.status === 409
        ? t
          ? 'Refresh and retry. Check for duplicate invoices or unfinished sessions, shifts and bookings before removing features.'
          : 'Email already in use. Choose a new owner email.'
        : 'Could not save. Check the fields and your connection.'
    return
  } finally {
    busy.value = false
  }
  await refresh()
  if (!t)
    selected.value =
      rows.value.find((row) => row.owners.includes(email.value.toLowerCase()))
        ?.id ?? ''
}
</script>
<template>
  <main class="platform">
    <p v-if="access.error || error" role="alert">{{ access.error || error }}</p>
    <p v-if="busy || access.busy" role="status">Loading…</p>
    <template v-if="access.user?.platformOwner">
      <div class="floor-head">
        <div>
          <span class="eyebrow">Platform owner</span>
          <h2>Tenants &amp; subscriptions</h2>
        </div>
        <div class="actions">
          <button :aria-pressed="!showPlans" @click="showPlans = false">
            Tenants</button
          ><button :aria-pressed="showPlans" @click="showPlans = true">
            Plans
          </button>
          <button
            v-if="!showPlans"
            class="primary"
            :disabled="busy"
            @click="edit('CREATE')"
          >
            Create tenant
          </button>
        </div>
      </div>
      <div class="totals">
        <article>
          Tenants<strong>{{ rows.length }}</strong>
        </article>
        <article>
          Active plans<strong>{{ active.length }}</strong>
        </article>
        <article>
          Monthly recurring revenue<strong>{{ php(monthly) }}</strong>
        </article>
        <article>
          Outstanding · {{ open.length }} invoices<strong>{{
            php(open.reduce((sum, i) => sum + i.amount, 0))
          }}</strong>
        </article>
      </div>
      <p v-if="notice" role="status">{{ notice }}</p>
      <PlanCatalog
        v-if="showPlans"
        :plans="plans"
        :busy="busy"
        @saved="planSaved"
      />
      <div v-else class="tenant-layout">
        <article>
          <div class="floor-head">
            <h3>Businesses</h3>
            <button :disabled="busy" @click="refresh">Refresh</button>
          </div>
          <label
            >Find tenant<input
              type="search"
              v-model="query"
              placeholder="Name, owner or plan"
          /></label>
          <label
            >Subscription status<select v-model="filter">
              <option value="">All statuses</option>
              <option v-for="s in ['UNASSIGNED', ...states.options]" :key="s">
                {{ s }}
              </option>
            </select></label
          >
          <div class="directory">
            <button
              v-for="t in visible"
              :key="t.id"
              :aria-pressed="current?.id === t.id"
              @click="selected = t.id"
            >
              {{ t.name
              }}<small
                >{{ t.plan ?? 'No plan' }} · {{ t.subscriptionStatus }}</small
              ><small>{{ t.owners.join(', ') }}</small>
            </button>
            <p v-if="!busy && !visible.length">No matching tenants.</p>
          </div>
        </article>
        <div v-if="current" class="detail">
          <article>
            <div class="floor-head">
              <h2>{{ current.name }}</h2>
              <b>{{ current.subscriptionStatus }}</b>
            </div>
            <p>
              {{ current.owners.join(', ') }} · {{ current.branches }}
              {{ current.branches === 1 ? 'branch' : 'branches' }} ·
              {{ current.members }}
              {{ current.members === 1 ? 'account' : 'accounts' }}
            </p>
            <h3>
              {{ current.plan ?? 'No plan assigned' }}
              <template v-if="current.amount != null"
                >· {{ php(current.amount) }} /
                {{ current.cycle === 'YEARLY' ? 'year' : 'month' }}</template
              >
            </h3>
            <p v-if="current.nextBill">
              {{
                current.subscriptionStatus === 'TRIAL'
                  ? 'Trial ends'
                  : 'Billing date'
              }}
              · {{ current.nextBill }}
            </p>
            <div class="actions">
              <button :disabled="busy" @click="edit('SUBSCRIBE')">
                Edit subscription
              </button>
              <button
                v-if="canIssue"
                :disabled="busy"
                class="primary"
                @click="edit('ISSUE')"
              >
                Issue invoice
              </button>
            </div>
            <p>
              Billing status does not block workspace access. Recording payment
              advances the current active billing date by one billing cycle.
            </p>
          </article>
          <article>
            <h3>Invoices</h3>
            <p v-if="!current.invoices.length">No invoices issued yet.</p>
            <div class="entry" v-for="bill in current.invoices" :key="bill.id">
              <div class="floor-head">
                <strong
                  >{{ php(bill.amount) }} · {{ bill.plan }} ·
                  {{ bill.cycle }}</strong
                ><b>{{
                  bill.status === 'OPEN' && bill.due < today()
                    ? 'OVERDUE'
                    : bill.status
                }}</b>
              </div>
              <p>
                Due {{ bill.due }}
                <template v-if="bill.paidAt"
                  >· Paid {{ localStamp(bill.paidAt) }}</template
                >
              </p>
              <small>{{ bill.id }}</small>
              <div class="actions" v-if="bill.status === 'OPEN'">
                <button :disabled="busy" @click="edit('PAY', bill)">
                  Record payment</button
                ><button :disabled="busy" @click="edit('VOID', bill)">
                  Void invoice
                </button>
              </div>
            </div>
          </article>
          <article>
            <h3>Recent activity</h3>
            <p v-if="!current.history.length">No platform changes yet.</p>
            <div class="entry" v-for="event in current.history" :key="event.id">
              <strong>{{ event.action }}</strong>
              <p>{{ event.reason }}</p>
              <small>{{ event.actor }} · {{ localStamp(event.at) }}</small>
            </div>
          </article>
        </div>
      </div>
      <dialog
        ref="dialog"
        aria-labelledby="platform-title"
        @cancel="busy && $event.preventDefault()"
        @close="password = ''"
      >
        <form @submit.prevent="save">
          <div class="floor-head">
            <h2 id="platform-title">{{ titles[action] }}</h2>
            <button type="button" :disabled="busy" @click="dialog?.close()">
              Close
            </button>
          </div>
          <fieldset :disabled="busy">
            <strong v-if="target">{{ target.name }}</strong>
            <template v-if="action === 'CREATE'">
              <label
                >Business name<input
                  v-model.trim="name"
                  required
                  maxlength="80"
              /></label>
              <label
                >New owner email<input
                  v-model.trim="email"
                  type="email"
                  required
                  maxlength="254"
              /></label>
              <label
                >Owner password<input
                  type="password"
                  v-model="password"
                  required
                  minlength="16"
                  maxlength="256"
                  autocomplete="new-password"
              /></label>
              <p>
                Share credentials securely. The owner creates the first branch
                after signing in.
              </p>
            </template>
            <template v-else-if="action === 'SUBSCRIBE'">
              <label
                >Subscription plan<select required v-model="planId">
                  <option disabled value="">Choose a plan</option>
                  <option v-for="p in plans" :value="p.id" :key="p.id">
                    {{ p.name }}
                  </option>
                </select></label
              >
              <label
                >Billing cycle<select v-model="cycle">
                  <option value="MONTHLY">Monthly</option>
                  <option value="YEARLY">Yearly</option>
                </select></label
              >
              <p v-if="chosen">
                <strong>{{
                  php(
                    cycle === 'MONTHLY'
                      ? chosen.monthlyPrice
                      : yearlyTotal(chosen),
                  )
                }}</strong>
                {{
                  cycle === 'MONTHLY'
                    ? 'per month'
                    : 'per year · ' + chosen.discount + '% off'
                }}
                · {{ chosen.tableLimit ?? 'Unlimited' }} tables ·
                {{ chosen.branchLimit ?? 'Unlimited' }} branches
              </p>
              <p v-if="target?.plan && !target.planId">
                Select a catalog plan to replace the existing custom price.
              </p>
              <label
                >Plan status<select v-model="state">
                  <option v-for="s in states.options" :key="s">{{ s }}</option>
                </select></label
              >
              <label
                >{{ state === 'TRIAL' ? 'Trial ends' : 'Billing date'
                }}<input type="date" required v-model="due"
              /></label>
              <p>Changes apply to future invoices only.</p>
            </template>
            <template v-else>
              <strong
                >{{ php(invoice?.amount ?? target?.amount ?? 0) }} · Due
                {{ invoice?.due ?? target?.nextBill }}</strong
              >
              <p v-if="action === 'PAY'">
                Confirm full payment received outside RackLuno. This marks the
                invoice paid without charging the customer.
              </p>
              <p v-else-if="action === 'VOID'">
                Voiding this invoice is permanent.
              </p>
              <p v-else>
                This creates an internal invoice. No email or payment request
                will be sent.
              </p>
            </template>
            <label
              >Reason<input
                v-model.trim="reason"
                maxlength="160"
                required
                placeholder="Do not include payment details"
            /></label>
            <p v-if="formError" role="alert">{{ formError }}</p>
            <button class="primary">{{ titles[action] }}</button>
          </fieldset>
        </form>
      </dialog>
    </template>
  </main>
</template>
<style scoped>
.platform,
.detail,
article,
.entry {
  display: grid;
  gap: var(--tile-gap);
  align-content: start;
  min-width: 0;
  overflow-wrap: anywhere;
}
.platform {
  max-width: 86rem;
  margin: auto;
  padding: var(--gutter);
}
.totals,
.tenant-layout {
  display: grid;
  gap: var(--tile-gap);
  grid-template-columns: repeat(4, minmax(0, 1fr));
}
.tenant-layout {
  grid-template-columns: minmax(17rem, 1fr) minmax(0, 2fr);
  align-items: start;
}
article,
dialog {
  background: var(--surface);
  color: var(--ink);
  border: 1px solid var(--edge);
  border-radius: var(--radius);
  box-shadow: var(--shadow);
}
article {
  padding: var(--pad);
}
.totals article,
p,
small {
  font-size: 0.87rem;
  color: var(--muted);
}
.totals strong {
  color: var(--ink);
  font-size: 1.5rem;
}
.totals article:first-child {
  background: var(--rail);
  color: var(--rail-text);
}
.totals article:first-child strong {
  color: var(--rail-active);
}
.directory {
  max-height: 55vh;
  overflow: auto;
  display: grid;
  gap: 0.5rem;
  padding: 0.3rem;
}
.directory button {
  text-align: left;
  display: grid;
  gap: 0.25rem;
}
.actions button[aria-pressed='true'] {
  background: var(--tint);
  color: var(--accent);
  border-color: var(--accent);
}
.directory button[aria-pressed='true'] {
  box-shadow: inset 4px 0 var(--accent);
}
.directory button[aria-pressed='true'],
b {
  background: var(--tint);
  border-color: var(--accent);
  color: var(--accent);
}
b {
  padding: 0.35rem 0.6rem;
  border-radius: 0.5rem;
  font-size: 0.75rem;
}
.entry {
  border-top: 1px solid var(--edge);
  padding-top: 1rem;
  gap: 0.4rem;
}
dialog {
  width: min(94vw, 32rem);
  max-height: 92dvh;
  margin: auto;
  overflow: auto;
}
dialog::backdrop {
  background: #061e238c;
}
[role='alert'] {
  color: var(--red);
}
@media (max-width: 800px) {
  .tenant-layout {
    grid-template-columns: 1fr;
  }
  .totals {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .directory {
    max-height: 15rem;
  }
}
</style>
