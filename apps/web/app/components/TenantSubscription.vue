<script setup lang="ts">
import {
  ownerBilling,
  yearlyTotal,
  featureNames,
  type Profile,
  type OwnerBilling,
} from '@rackluno/shared'
import { useAccess, ApiError } from '../stores/access'
const props = defineProps<{ member: Profile['memberships'][number] }>()
const access = useAccess()
const owner = computed(() => props.member.role === 'OWNER')
const path = '/subscriptions/' + props.member.businessId
const data = ref<OwnerBilling>()
const busy = ref(false)
const error = ref('')
const planId = ref('')
const cycle = ref<OwnerBilling['cycle']>('MONTHLY')
const plan = computed(() =>
  data.value?.subscriptions.find((p) => p.id === planId.value),
)
const amount = computed(
  () =>
    plan.value &&
    (cycle.value === 'YEARLY'
      ? yearlyTotal(plan.value)
      : plan.value.monthlyPrice),
)
const renewal = computed(
  () => data.value?.subscriptionStatus === 'ACTIVE' && !!data.value.planId,
)
const pending = computed(() =>
  data.value?.invoices.some((i) => i.status === 'OPEN'),
)
const suspended = computed(() => props.member.access.state === 'PAUSED')
async function load(request = false) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    if (request && plan.value && data.value) {
      await access.floorRequest(path + '/renew', {
        planId: plan.value.id,
        planVersion: plan.value.version,
        cycle: cycle.value,
        subscriptionVersion: data.value.subscriptionVersion,
      })
    }
    await access.checkAccess()
    if (owner.value) {
      const row = ownerBilling.parse(await access.floorRequest(path))
      data.value = row
      planId.value = row.planId ?? row.subscriptions[0]?.id ?? ''
      cycle.value = row.cycle
    }
  } catch (e) {
    error.value =
      e instanceof ApiError && e.status === 409
        ? 'Check for an existing invoice or a plan change. Refresh before trying again.'
        : 'Could not update billing. Check your connection and refresh.'
  } finally {
    busy.value = false
  }
}
onMounted(() => {
  if (owner.value) void load()
})
</script>
<template>
  <div class="subscription-page">
    <section class="summary">
      <div class="spread">
        <h2>
          {{ member.access.allowed ? 'Subscription' : 'Subscription required' }}
        </h2>
        <button :disabled="busy" @click="load()">
          <UIcon name="i-lucide-refresh-cw" />Refresh access
        </button>
      </div>
      <div class="account-state">
        <span>{{ member.access.state }}</span
        ><strong>{{ member.name }}</strong>
      </div>
      <p v-if="member.access.through">
        {{ member.access.allowed ? 'Access through' : 'Access ended after' }}
        {{ member.access.through }} (Manila time)
      </p>
      <p v-if="!owner && !member.access.allowed">
        Contact your business owner to restore workspace access.
      </p>
      <p v-else-if="suspended">
        Contact the platform administrator to reactivate this business.
      </p>
      <p v-if="busy" role="status">Updating subscription…</p>
      <p v-if="error" role="alert">{{ error }}</p>
    </section>
    <LazySubscriptionCloseout
      v-if="!member.access.allowed && member.permissions.includes('OPERATIONS')"
      :business-id="member.businessId"
    />
    <template v-if="owner && data">
      <section>
        <h3>{{ data.plan ?? 'No plan assigned' }}</h3>
        <p v-if="data.plan">
          {{ data.cycle }} ·
          {{
            data.subscriptionStatus === 'TRIAL' ? 'Trial ends' : 'Billing date'
          }}
          {{ data.nextBill }} · {{ data.graceDays }} payment grace
          {{ data.graceDays === 1 ? 'day' : 'days' }}
        </p>
        <p v-if="pending">
          An invoice is open. See invoice history below for payment and review
          status.
        </p>
        <form v-else-if="!suspended && plan" @submit.prevent="load(true)">
          <div class="choices">
            <label
              >Subscription plan<select v-model="planId" :disabled="renewal">
                <option
                  v-for="p in data.subscriptions"
                  :key="p.id"
                  :value="p.id"
                >
                  {{ p.name }}
                </option>
              </select></label
            >
            <label
              >Billing cycle<select v-model="cycle" :disabled="renewal">
                <option>MONTHLY</option>
                <option>YEARLY</option>
              </select></label
            >
          </div>
          <p class="plan-features">
            {{ plan.tableLimit ?? 'Unlimited' }}
            {{ plan.tableLimit === 1 ? 'table' : 'tables' }} ·
            {{ plan.branchLimit ?? 'Unlimited' }}
            {{ plan.branchLimit === 1 ? 'branch' : 'branches' }} ·
            {{ plan.features.map((f) => featureNames[f]).join(' · ') }}
          </p>
          <div class="spread">
            <strong
              >{{ php(amount ?? 0) }}
              {{ cycle === 'MONTHLY' ? 'per month' : 'per year' }}
              {{
                cycle === 'YEARLY' && plan.discount
                  ? '· ' + plan.discount + '% off'
                  : ''
              }}</strong
            >
            <button class="primary" :disabled="busy || !amount">
              Request invoice
            </button>
          </div>
          <p>
            Payment is arranged separately with the platform administrator.
            Contact them for plan changes or free plans.
          </p>
        </form>
        <p v-else-if="!suspended">
          No plans available. Contact the platform administrator.
        </p>
      </section>
      <section>
        <h3><UIcon name="i-lucide-receipt-text" />Invoice history</h3>
        <p v-if="!data.invoices.length">No invoices yet.</p>
        <div v-for="i in data.invoices" :key="i.id" class="invoice">
          <div class="spread">
            <span>{{ i.plan }} · {{ i.cycle }}<br />Due {{ i.due }}</span>
            <strong>{{ php(i.amount) }} · {{ i.status }}</strong>
          </div>
          <small>Invoice {{ i.id }}</small>
          <p v-if="i.proof">
            {{ i.proof.method }} · Submitted
            {{ localStamp(i.proof.submittedAt) }}
          </p>
          <strong
            class="pending-note"
            v-if="i.proof?.status === 'PENDING'"
            role="status"
            >Awaiting payment review</strong
          >
          <template v-else>
            <p v-if="i.proof?.rejection" role="status">
              Payment rejected · {{ i.proof.rejection }}
            </p>
            <p v-if="i.paidAt">Confirmed {{ localStamp(i.paidAt) }}</p>
            <PaymentProofForm
              v-if="i.status === 'OPEN'"
              :business-id="member.businessId"
              :invoice-id="i.id"
              :version="data.subscriptionVersion"
              @submitted="load()"
            />
          </template>
        </div>
      </section>
    </template>
  </div>
</template>
<style scoped>
.subscription-page,
.subscription-page :deep(section),
form {
  display: grid;
  gap: var(--tile-gap);
  min-width: 0;
}
.subscription-page :deep(section) {
  background: var(--surface);
  border: 1px solid var(--edge);
  border-radius: var(--radius);
  padding: var(--pad);
  box-shadow: var(--shadow);
}
.subscription-page :deep(.spread) {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: var(--tile-gap);
}
.subscription-page section.summary {
  background: var(--club);
  border: none;
  color: white;
}
.summary p:not([role]) {
  color: #d7eee9;
}
.summary h2 {
  font-size: clamp(1.5rem, 2.25vw, 2rem);
}
.account-state,
.subscription-page h3 {
  display: flex;
  align-items: center;
  gap: 0.7rem;
  flex-wrap: wrap;
  overflow-wrap: anywhere;
}
.subscription-page h3 {
  font-size: 1.2rem;
}
.account-state span {
  padding: 0.25rem 0.6rem;
  color: #113832;
  background: #aaf5cf;
  font-size: var(--caption);
  letter-spacing: 0.06em;
  font-weight: 700;
  border-radius: 0.45rem;
}
.summary [role='status'] {
  color: white;
}
.summary [role='alert'] {
  background: var(--surface);
}
.subscription-page form {
  padding: 0;
}
.plan-features,
.pending-note {
  padding: 0.9rem 1rem;
  border-radius: var(--control-radius);
  background: var(--soft);
  font-size: 0.9rem;
}
.pending-note {
  color: var(--amber);
  background: color-mix(in srgb, var(--amber) 8%, var(--surface));
}
.invoice small {
  color: var(--muted);
}

.choices {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(15rem, 100%), 1fr));
  gap: var(--gap);
}
.invoice {
  display: grid;
  gap: 0.75rem;
  min-width: 0;
  overflow-wrap: anywhere;
  border-top: 1px solid var(--edge);
  padding-top: var(--tile-gap);
}
</style>
