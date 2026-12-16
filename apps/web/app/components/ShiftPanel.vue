<script setup lang="ts">
import type { PosCommand, Register } from '@rackluno/shared'
defineProps<{ shift: Register['shift'] }>()
const emit = defineEmits<{ command: [cmd: PosCommand] }>()
const amount = ref('')
</script>
<template>
  <section class="pos-stack">
    <h3>My shift</h3>
    <template v-if="shift">
      <p>
        {{ shift.closedAt ? 'Closed' : 'Open' }} ·
        {{ localStamp(shift.openedAt) }}
        <span v-if="shift.closedAt">– {{ localStamp(shift.closedAt) }}</span>
      </p>
      <div class="pos-scroll">
        <table>
          <thead>
            <tr>
              <th>Method</th>
              <th>Sales</th>
              <th>Refunds</th>
              <th>Net</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in shift.totals" :key="row.method">
              <th>{{ methodNames[row.method] }}</th>
              <td>{{ php(row.sales) }}</td>
              <td>{{ php(row.refunds) }}</td>
              <td>{{ php(row.net) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="ledger-row">
        <span>Opening cash</span>{{ php(shift.opening) }}
      </div>
      <strong class="ledger-row"
        ><span>Expected cash</span>{{ php(shift.expected) }}</strong
      >
      <template v-if="shift.counted !== null && shift.variance !== null">
        <div class="ledger-row">
          <span>Counted cash</span>{{ php(shift.counted) }}
        </div>
        <strong class="ledger-row"
          ><span>Variance</span>{{ php(shift.variance) }}</strong
        >
      </template>
    </template>
    <form
      v-if="!shift || shift.closedAt"
      @submit.prevent="
        emit('command', { action: 'open', opening: centavos(amount) })
      "
    >
      <label
        >Opening cash (PHP)<input
          v-model="amount"
          type="number"
          min="0"
          step="0.01"
          required
      /></label>
      <button class="primary">Open shift</button>
    </form>
    <form
      v-else
      @submit.prevent="
        emit('command', {
          action: 'close',
          shiftId: shift.id,
          counted: centavos(amount),
        })
      "
    >
      <label
        >Counted cash (PHP)<input
          v-model="amount"
          type="number"
          min="0"
          step="0.01"
          required
      /></label>
      <p v-if="Number.isFinite(centavos(amount))">
        Variance {{ php(centavos(amount) - shift.expected) }}
      </p>
      <button>Close shift</button>
    </form>
  </section>
</template>
