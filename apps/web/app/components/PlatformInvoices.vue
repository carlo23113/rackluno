<script setup lang="ts">
import type { Tenant } from '@rackluno/shared'
import { php, localStamp } from '../utils/pos'
const props = defineProps<{ rows: Tenant[]; today: string }>()
const emit = defineEmits<{ select: [tenant: Tenant, invoiceId: string] }>()
const query = ref('')
const status = ref('')
const all = computed(() =>
  props.rows
    .flatMap((tenant) =>
      tenant.invoices.map((bill) => ({
        tenant,
        bill,
        state:
          bill.status === 'OPEN' && bill.due < props.today
            ? 'OVERDUE'
            : bill.status,
      })),
    )
    .sort((a, b) => b.bill.due.localeCompare(a.bill.due)),
)
const waiting = computed(
  () => all.value.filter((row) => row.bill.proof?.status === 'PENDING').length,
)
const visible = computed(() =>
  all.value.filter(
    ({ tenant, bill, state }) =>
      (status.value === 'PENDING'
        ? bill.proof?.status === 'PENDING'
        : !status.value || state === status.value) &&
      [tenant.name, bill.id, bill.plan, ...tenant.owners]
        .join(' ')
        .toLowerCase()
        .includes(query.value.toLowerCase().trim()),
  ),
)
</script>
<template>
  <section class="surface ledger">
    <div class="spread">
      <h2>
        Invoice history <span class="count">{{ visible.length }}</span>
      </h2>
      <div class="tools">
        <button
          class="review-filter"
          :aria-pressed="status === 'PENDING'"
          @click="status = status === 'PENDING' ? '' : 'PENDING'"
        >
          <UIcon name="i-lucide-clock-3" />Awaiting review ({{ waiting }})
        </button>
        <label class="lookup"
          ><span class="sr-only">Find invoice</span
          ><UIcon name="i-lucide-search" /><input
            type="search"
            v-model="query"
            placeholder="Tenant, plan or invoice ID"
        /></label>
        <label
          ><span class="sr-only">Invoice status</span
          ><select v-model="status">
            <option value="">All statuses</option>
            <option value="PENDING">Awaiting review</option>
            <option
              v-for="state in ['Open', 'Overdue', 'Paid', 'Void']"
              :key="state"
              :value="state.toUpperCase()"
            >
              {{ state }}
            </option>
          </select></label
        >
      </div>
    </div>
    <div v-if="visible.length">
      <div class="bill columns" aria-hidden="true">
        <span>Tenant / invoice ID</span><span>Plan</span><span>Due date</span
        ><span>Status</span><span>Amount</span>
      </div>
      <button
        v-for="{ tenant, bill, state } in visible"
        :key="bill.id"
        class="bill"
        @click="emit('select', tenant, bill.id)"
      >
        <span
          ><strong>{{ tenant.name }}</strong
          ><small>{{ bill.id }}</small
          ><small class="needs-review" v-if="bill.proof?.status === 'PENDING'"
            >Awaiting review</small
          ></span
        >
        <span
          >{{ bill.plan
          }}<small>{{
            bill.cycle === 'YEARLY' ? 'Yearly' : 'Monthly'
          }}</small></span
        >
        <span
          ><span class="due-label">Due </span>{{ bill.due
          }}<small v-if="bill.paidAt"
            >Paid {{ localStamp(bill.paidAt) }}</small
          ></span
        >
        <span class="badge" :data-state="state">{{ state }}</span>
        <strong>{{ php(bill.amount) }}</strong>
        <UIcon name="i-lucide-chevron-right" />
      </button>
    </div>
    <div v-else class="blank">
      <UIcon name="i-lucide-receipt-text" /><strong>{{
        all.length ? 'No matching invoices' : 'No invoices yet'
      }}</strong>
      <p>
        {{
          all.length
            ? 'Try a different name or status.'
            : 'Issue an invoice from a tenant’s active subscription.'
        }}
      </p>
    </div>
  </section>
</template>
<style scoped>
.bill .needs-review {
  color: var(--amber);
  font-weight: 650;
}
.review-filter[aria-pressed='true'] {
  background: var(--tint);
  border-color: var(--accent);
  color: var(--accent);
}

.ledger {
  overflow: hidden;
}
.spread {
  padding: var(--pad);
}
.tools {
  display: flex;
  gap: 0.5rem;
  flex-wrap: wrap;
}
.bill {
  display: grid;
  grid-template-columns:
    minmax(0, 2fr) minmax(0, 1fr) minmax(0, 1.3fr)
    7rem minmax(0, 1fr) 1.2rem;
  align-items: center;
  gap: 1rem;
  padding: 1rem var(--pad);
  width: 100%;
  text-align: left;
  font-weight: 500;
  border: 0;
  border-top: 1px solid var(--edge);
  border-radius: 0;
}
.bill:focus-visible {
  outline-offset: -4px;
}
.columns {
  background: var(--paper);
  color: var(--muted);
  font-size: 0.79rem;
  font-weight: 650;
  padding-block: 0.7rem;
}
.bill > :nth-child(5) {
  text-align: right;
}
.bill small {
  display: block;
  margin-top: 0.2rem;
}
.due-label {
  display: none;
}
@media (max-width: 820px) {
  .columns {
    display: none;
  }
  .bill {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 0.5rem;
  }
  .bill > :nth-child(1) {
    grid-column: 1/-1;
  }
  .bill > :nth-child(4) {
    grid-column: 2;
    grid-row: 2;
    justify-self: end;
  }
  .bill > :nth-child(6) {
    display: none;
  }

  .tools,
  .tools label {
    width: 100%;
  }
  .due-label {
    display: inline;
  }
}
</style>
