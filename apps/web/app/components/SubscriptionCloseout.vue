<script setup lang="ts">
import { closeout, type Closeout, type Tender } from '@rackluno/shared'
import { itemTotal } from '@rackluno/billing'
import { useAccess } from '../stores/access'
const props = defineProps<{ businessId: string }>()
const access = useAccess()
const rows = ref<Closeout>([])
const busy = ref(false)
const error = ref('')
const reasons = reactive<Record<string, string>>({})
type Play = Closeout[number]['sessions'][number]
function target({ sessionId, tableId, version }: Play) {
  return { sessionId, tableId, version }
}
async function update(
  branchId?: string,
  endpoint?: 'pos' | 'floor',
  command?: object,
) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    if (command)
      await access.floorRequest(
        '/businesses/' +
          props.businessId +
          '/branches/' +
          branchId +
          '/' +
          endpoint,
        command,
      )
    rows.value = closeout.parse(
      await access.floorRequest(
        '/subscriptions/' + props.businessId + '/closeout',
      ),
    )
  } catch {
    error.value =
      'Could not confirm table or shift status. Refresh before retrying. Check stock and payment totals.'
  } finally {
    busy.value = false
  }
}
function pay(
  branch: Closeout[number],
  play: Play,
  payments: { method: Tender; amount: number }[],
) {
  if (branch.shift)
    void update(branch.branchId, 'pos', {
      action: 'checkout',
      ...target(play),
      payments,
      shiftId: branch.shift.id,
      checkoutKey: play.sessionId,
    })
}
onMounted(() => update())
</script>
<template>
  <section v-if="rows.length || busy || error">
    <div class="spread">
      <h3>Finish existing sessions and shifts</h3>
      <button :disabled="busy" @click="update()">Refresh closeout</button>
    </div>
    <p v-if="busy" role="status">Checking outstanding work…</p>
    <p v-if="error" role="alert">{{ error }}</p>
    <fieldset
      v-for="b in rows"
      :key="b.branchId"
      :disabled="busy"
      class="pos-stack"
    >
      <legend>{{ b.name }}</legend>
      <ShiftPanel
        v-if="access.enabled('POS')"
        :key="b.shift?.id"
        :shift="b.shift"
        @command="update(b.branchId, 'pos', $event)"
      />
      <section v-for="s in b.sessions" :key="s.sessionId">
        <h3>{{ s.name }} · {{ s.stopped ? 'Stopped' : 'In progress' }}</h3>
        <div v-for="line in s.items" :key="line.id">
          {{ line.quantity }} × {{ line.name }} ·
          {{ php(line.quantity * line.price) }}
          <form
            v-if="access.membership?.permissions.includes('REGISTER_ADMIN')"
            class="spread"
            @submit.prevent="
              update(b.branchId, 'pos', {
                action: 'void',
                ...target(s),
                lineId: line.id,
                reason: reasons[line.id],
              })
            "
          >
            <label
              >Reason for void<input
                v-model.trim="reasons[line.id]"
                maxlength="160"
                required /></label
            ><button>Void item</button>
          </form>
        </div>
        <strong
          >{{ s.stopped ? 'Total due' : 'Estimate at last refresh' }} ·
          {{ php(s.fee + itemTotal(s.items)) }}</strong
        >
        <button
          v-if="!s.stopped"
          @click="
            update(b.branchId, 'floor', {
              action: 'stop',
              ...target(s),
              reason: 'Subscription closeout',
            })
          "
        >
          Stop session
        </button>
        <button
          v-else-if="!access.enabled('POS')"
          @click="
            update(b.branchId, 'floor', {
              action: 'externalSettlement',
              ...target(s),
              reason: 'Subscription closeout',
            })
          "
        >
          Confirm external settlement
        </button>
        <PaymentPanel
          v-else-if="b.shift"
          :due="s.fee + itemTotal(s.items)"
          :shortage="false"
          @pay="pay(b, s, $event)"
        />
        <p v-else>Open a shift to settle this table.</p>
      </section>
    </fieldset>
  </section>
</template>
