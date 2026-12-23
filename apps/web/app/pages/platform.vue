<script setup lang="ts">
import {
  catalogPlan,
  yearlyTotal,
  type CatalogPlan,
  platformCommand,
  tenants,
  states,
  billingAccess,
  type Tenant,
} from '@rackluno/shared'
import { useAccess, ApiError } from '../stores/access'
import { php, localStamp } from '../utils/pos'

defineOptions({ name: 'PlatformPortal' })
const access = useAccess()
const route = useRoute()
const loaded = ref(false)
const view = computed(() =>
  route.query.view === 'monitoring'
    ? 'monitoring'
    : route.query.view === 'plans'
      ? 'plans'
      : route.query.view === 'invoices'
        ? 'invoices'
        : route.query.view === 'audit'
          ? 'audit'
          : 'tenants',
)
const pageTitle = computed(
  () =>
    ({
      monitoring: 'Monitoring',
      audit: 'Audit log',
      tenants: 'Tenant overview',
      plans: 'Subscription plans',
      invoices: 'Invoices',
    })[view.value],
)
const subtitle = computed(
  () =>
    ({
      monitoring:
        'API health, response times and recent errors on this server.',
      audit: 'Review tenant, subscription, invoice and plan changes.',
      tenants: 'Manage businesses, subscriptions and billing.',
      plans: 'Compare pricing, limits and features across your catalog.',
      invoices:
        'Select an invoice to review billing and payments for that tenant.',
    })[view.value],
)
useHead({ title: () => pageTitle.value + ' · RackLuno' })
const catalog = ref<{ open: () => void }>()
const tenantTitle = ref<HTMLHeadingElement>()
const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word.charAt(0))
    .join('')
    .toUpperCase()
const plural = (n: number, unit: string, many = unit + 's') =>
  n + ' ' + (n === 1 ? unit : many)
const formatDate = (date: string) =>
  new Date(date + 'T00:00:00Z').toLocaleDateString('en-PH', {
    timeZone: 'UTC',
    dateStyle: 'medium',
  })
function clearSearch() {
  query.value = filter.value = ''
}
async function showTenant(tenant: Tenant, invoiceId?: string) {
  const fromInvoice = view.value === 'invoices'
  selected.value = tenant.id
  if (fromInvoice) {
    clearSearch()
    await navigateTo('/platform')
  }
  await nextTick()
  if (invoiceId) {
    const entry = document.getElementById('invoice-' + invoiceId)
    if (entry) {
      entry.focus({ preventScroll: true })
      entry.scrollIntoView({ block: 'center' })
      return
    }
  }
  if (fromInvoice || window.matchMedia('(max-width: 820px)').matches)
    tenantTitle.value?.focus()
}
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
      (!filter.value || t.access.state === filter.value) &&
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
  rows.value.filter(
    (t) => t.access.state === 'ACTIVE' || t.access.state === 'GRACE',
  ),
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
const pendingReviews = computed(
  () => invoices.value.filter((i) => i.proof?.status === 'PENDING').length,
)
const open = computed(() => invoices.value.filter((i) => i.status === 'OPEN'))
const today = () =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Manila' }).format(
    new Date(),
  )
const branchCount = computed(() =>
  rows.value.reduce((n, t) => n + t.branches, 0),
)
const overdue = computed(() => open.value.filter((i) => i.due < today()).length)
const billState = (bill: Tenant['invoices'][number]) =>
  bill.status === 'OPEN' && bill.due < today() ? 'OVERDUE' : bill.status
watch(view, () => {
  notice.value = ''
})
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
    loaded.value = true
  } catch (e) {
    if (e instanceof ApiError && e.status === 403) {
      loaded.value = false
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
      loaded.value = false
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
const action = ref<keyof typeof titles>('CREATE')
const target = ref<Tenant>()
const invoice = ref<Tenant['invoices'][number]>()
const formError = ref('')
const name = ref('')
const email = ref('')
const password = ref('')
const reason = ref('')
const planId = ref('')
const chosen = computed(() => plans.value.find((p) => p.id === planId.value))
const graceDays = ref(0)
const cycle = ref<Tenant['cycle']>('MONTHLY')
const due = ref('')
const state = ref<Tenant['subscriptionStatus']>('ACTIVE')
function edit(kind: keyof typeof titles, bill?: Tenant['invoices'][number]) {
  action.value = kind
  invoice.value = bill
  const t = kind === 'CREATE' ? undefined : current.value
  target.value = t
  state.value =
    t && t.subscriptionStatus !== 'UNASSIGNED' ? t.subscriptionStatus : 'ACTIVE'
  planId.value = t?.planId ?? ''
  graceDays.value = t?.graceDays ?? 0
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
              graceDays: graceDays.value,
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
          ? 'Refresh and retry. Review pending payment proofs first. Check for duplicate invoices or unfinished sessions, shifts and bookings before removing features.'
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
  <main class="home" :aria-busy="access.busy || busy">
    <PlatformNav v-if="access.user?.platformOwner" :pending="pendingReviews" />
    <div class="platform">
      <div v-if="access.error || error" role="alert" class="spread feedback">
        {{ access.error || error }}
        <button :disabled="busy || access.busy" @click="access.reload()">
          Retry
        </button>
      </div>
      <p v-if="!loaded && (busy || access.busy)" role="status">
        Loading platform…
      </p>
      <template
        v-if="access.user?.platformOwner && (loaded || view === 'monitoring')"
      >
        <div class="spread heading">
          <div>
            <h2>{{ pageTitle }}</h2>
            <p>{{ subtitle }}</p>
          </div>
          <div class="tools">
            <button
              v-if="view === 'tenants' || view === 'invoices'"
              :disabled="busy"
              @click="refresh"
            >
              <UIcon name="i-lucide-refresh-cw" />Refresh billing
            </button>
            <button
              v-if="view === 'tenants'"
              class="primary"
              :disabled="busy"
              @click="edit('CREATE')"
            >
              <UIcon name="i-lucide-plus" />Create tenant
            </button>
            <button
              v-if="view === 'plans'"
              class="primary"
              :disabled="busy"
              @click="catalog?.open()"
            >
              <UIcon name="i-lucide-plus" />Create plan
            </button>
          </div>
        </div>
        <div v-if="notice" class="feedback" role="status">
          <UIcon name="i-lucide-circle-check" />{{ notice
          }}<button class="icon-btn" aria-label="Dismiss" @click="notice = ''">
            <UIcon name="i-lucide-x" />
          </button>
        </div>
        <LazyPlatformMonitoring v-if="view === 'monitoring'" />
        <LazyAuditLog
          v-else-if="view === 'audit'"
          :locations="rows"
          global-access
        />
        <PlanCatalog
          v-else-if="view === 'plans'"
          ref="catalog"
          :plans="plans"
          :busy="busy"
          :tenants="rows"
          @saved="planSaved"
        />
        <template v-else>
          <div v-if="view === 'tenants'" class="totals">
            <article class="surface revenue">
              <div>
                <UIcon name="i-lucide-wallet" />Monthly recurring revenue
              </div>
              <strong>{{ php(monthly) }}</strong>
              <small>Active subscriptions</small>
            </article>
            <article class="surface">
              <div><UIcon name="i-lucide-building-2" />Total tenants</div>
              <strong>{{ rows.length }}</strong
              ><small>{{ plural(branchCount, 'branch', 'branches') }}</small>
            </article>
            <article class="surface">
              <div>
                <UIcon name="i-lucide-circle-check" />Active subscriptions
              </div>
              <strong>{{ active.length }}</strong>
              <small
                >{{ rows.filter((t) => t.access.state === 'TRIAL').length }} on
                trial</small
              >
            </article>
            <article class="surface">
              <div><UIcon name="i-lucide-receipt-text" />Outstanding</div>
              <strong>{{
                php(open.reduce((sum, i) => sum + i.amount, 0))
              }}</strong>
              <small
                >{{ plural(open.length, 'unpaid invoice') }} ·
                <span :class="{ late: overdue }"
                  >{{ overdue }} overdue</span
                ></small
              >
            </article>
          </div>
          <PlatformInvoices
            v-if="view === 'invoices'"
            :rows="rows"
            :today="today()"
            @select="showTenant"
          />
          <div v-else class="tenant-layout">
            <section class="surface directory">
              <h2>
                Tenant directory <span class="count">{{ visible.length }}</span>
              </h2>
              <label class="lookup"
                ><span class="sr-only">Find tenant</span
                ><UIcon name="i-lucide-search" />
                <input
                  type="search"
                  v-model="query"
                  placeholder="Search name, owner or plan"
              /></label>
              <label>
                <span class="sr-only">Subscription status</span>
                <select v-model="filter">
                  <option value="">All statuses</option>
                  <option
                    v-for="s in billingAccess.shape.state.options"
                    :value="s"
                    :key="s"
                  >
                    {{ s[0] }}{{ s.slice(1).toLowerCase() }}
                  </option>
                </select>
              </label>
              <div class="list">
                <button
                  v-for="t in visible"
                  :key="t.id"
                  :aria-pressed="current?.id === t.id"
                  @click="showTenant(t)"
                >
                  <span class="monogram" aria-hidden="true">{{
                    initials(t.name)
                  }}</span>
                  <span class="row-copy"
                    ><strong>{{ t.name }}</strong
                    ><small
                      >{{ t.plan ?? 'No plan' }} ·
                      {{ plural(t.branches, 'branch', 'branches') }}</small
                    ><small
                      class="needs-review"
                      v-if="
                        t.invoices.some((i) => i.proof?.status === 'PENDING')
                      "
                      ><UIcon name="i-lucide-clock-3" />Payment awaiting
                      review</small
                    ></span
                  >
                  <UIcon name="i-lucide-chevron-right" />
                </button>
              </div>
              <button v-if="query || filter" @click="clearSearch">
                Clear filters
              </button>
            </section>
            <div v-if="current" class="detail">
              <section class="surface account">
                <div class="identity-line">
                  <span class="monogram" aria-hidden="true">{{
                    initials(current.name)
                  }}</span>
                  <div>
                    <div class="name-line">
                      <h2 ref="tenantTitle" tabindex="-1">
                        {{ current.name }}
                      </h2>
                      <span class="badge" :data-state="current.access.state">{{
                        current.access.state
                      }}</span>
                    </div>
                    <p>{{ current.owners.join(', ') }}</p>
                    <p class="terms">
                      {{ current.graceDays }} grace
                      {{ current.graceDays === 1 ? 'day' : 'days' }} · Workspace
                      {{ current.access.allowed ? 'available' : 'restricted' }}
                    </p>
                  </div>
                </div>
                <div class="usage">
                  <span
                    ><UIcon name="i-lucide-store" />{{
                      plural(current.branches, 'branch', 'branches')
                    }}</span
                  ><span
                    ><UIcon name="i-lucide-users" />{{
                      plural(current.members, 'account')
                    }}</span
                  >
                </div>
                <div class="subscription">
                  <div>
                    <small>Subscription</small
                    ><strong>{{ current.plan ?? 'No plan assigned' }}</strong>
                  </div>
                  <div>
                    <small>Billing cycle</small
                    ><strong>{{
                      current.amount == null
                        ? '—'
                        : php(current.amount) +
                          (current.cycle === 'YEARLY' ? ' / year' : ' / month')
                    }}</strong>
                  </div>
                  <div>
                    <small>{{
                      current.subscriptionStatus === 'TRIAL'
                        ? 'Trial ends'
                        : 'Billing date'
                    }}</small
                    ><strong>{{
                      current.nextBill ? formatDate(current.nextBill) : '—'
                    }}</strong>
                  </div>
                  <button
                    :class="{ primary: !current.plan }"
                    :disabled="busy"
                    @click="edit('SUBSCRIBE')"
                  >
                    <UIcon name="i-lucide-pencil" />Edit subscription
                  </button>
                </div>
              </section>
              <section class="surface records">
                <div class="spread">
                  <h2>
                    <UIcon name="i-lucide-receipt-text" />Invoices
                    <span class="count">{{ current.invoices.length }}</span>
                  </h2>
                  <button
                    v-if="canIssue"
                    :disabled="busy"
                    class="primary"
                    @click="edit('ISSUE')"
                  >
                    <UIcon name="i-lucide-plus" />Issue invoice
                  </button>
                </div>
                <div v-if="!current.invoices.length" class="blank">
                  <UIcon name="i-lucide-file-text" />
                  <strong>No invoices yet</strong>
                  <p>
                    {{
                      canIssue
                        ? 'Issue the first invoice for this subscription.'
                        : 'Invoices will appear here once issued.'
                    }}
                  </p>
                </div>
                <div
                  class="entry"
                  :id="'invoice-' + bill.id"
                  tabindex="-1"
                  v-for="bill in current.invoices"
                  :key="bill.id"
                >
                  <div class="spread">
                    <strong
                      >{{ php(bill.amount) }} · {{ bill.plan }} ·
                      {{ bill.cycle }}
                      {{ bill.requestedPlanId ? '· Activation' : '' }}</strong
                    >
                    <span class="badge" :data-state="billState(bill)">{{
                      billState(bill)
                    }}</span>
                  </div>
                  <p>
                    Due {{ formatDate(bill.due) }}
                    <template v-if="bill.paidAt"
                      >· Paid {{ localStamp(bill.paidAt) }}</template
                    >
                  </p>
                  <small>{{ bill.id }}</small>
                  <div v-if="bill.proof" class="tools">
                    <span
                      >{{ bill.proof.method }} · {{ bill.proof.status }}</span
                    >
                    <PaymentReview
                      :key="bill.proof.id"
                      :tenant="current"
                      :invoice="bill"
                      :proof="bill.proof"
                      @reviewed="refresh"
                    />
                  </div>
                  <div
                    class="tools"
                    v-if="
                      bill.status === 'OPEN' && bill.proof?.status !== 'PENDING'
                    "
                  >
                    <button :disabled="busy" @click="edit('PAY', bill)">
                      Record payment
                    </button>
                    <button
                      class="danger"
                      :disabled="busy"
                      @click="edit('VOID', bill)"
                    >
                      Void invoice
                    </button>
                  </div>
                </div>
              </section>
              <section class="surface records">
                <h2><UIcon name="i-lucide-history" />Recent activity</h2>
                <p v-if="!current.history.length" class="quiet">
                  No platform changes recorded for this tenant.
                </p>
                <div
                  class="entry history"
                  v-for="event in current.history"
                  :key="event.id"
                >
                  <strong>{{ event.action }}</strong>
                  <p>{{ event.reason }}</p>
                  <small>{{ event.actor }} · {{ localStamp(event.at) }}</small>
                </div>
              </section>
            </div>
            <div v-else class="surface blank">
              <UIcon name="i-lucide-building-2" /><strong>{{
                rows.length ? 'No matching tenants' : 'No tenants yet'
              }}</strong>
              <p>
                {{
                  rows.length
                    ? 'Try another name or clear your filters.'
                    : 'Create a tenant to start managing subscriptions.'
                }}
              </p>
            </div>
          </div>
        </template>
        <dialog
          ref="dialog"
          aria-labelledby="platform-title"
          @cancel="busy && $event.preventDefault()"
          @close="password = ''"
        >
          <form @submit.prevent="save">
            <div class="floor-head">
              <h2 id="platform-title">
                {{
                  action === 'SUBSCRIBE' ? 'Edit subscription' : titles[action]
                }}
              </h2>
              <button type="button" :disabled="busy" @click="dialog?.close()">
                Close
              </button>
            </div>
            <fieldset :disabled="busy">
              <strong class="summary" v-if="target">{{ target.name }}</strong>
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
                  Use at least 16 characters. Share credentials securely. The
                  owner creates the first branch after signing in.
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
                <p class="summary" v-if="chosen">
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
                    <option v-for="s in states.options" :key="s">
                      {{ s }}
                    </option>
                  </select></label
                >
                <label
                  >{{ state === 'TRIAL' ? 'Trial ends' : 'Billing date'
                  }}<input type="date" required v-model="due"
                /></label>
                <label
                  >Payment grace period (days)<input
                    type="number"
                    min="0"
                    max="90"
                    required
                    v-model.number="graceDays"
                /></label>
                <p>
                  Grace applies after the billing date, excluding trials.
                  Pausing or cancelling restricts access immediately. Saving
                  voids pending activation requests.
                </p>
              </template>
              <template v-else>
                <strong
                  >{{ php(invoice?.amount ?? target?.amount ?? 0) }} · Due
                  {{ invoice?.due ?? target?.nextBill }}</strong
                >
                <p v-if="action === 'PAY'">
                  Confirm full payment received outside RackLuno. This marks the
                  invoice paid without charging the customer.
                  <strong v-if="invoice?.requestedPlanId"
                    >This activates {{ invoice.plan }} for this tenant.</strong
                  >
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
              <button :class="action === 'VOID' ? 'danger' : 'primary'">
                {{ busy ? 'Saving…' : titles[action] }}
              </button>
            </fieldset>
          </form>
        </dialog>
      </template>
    </div>
  </main>
</template>
<style src="../platform.css"></style>
