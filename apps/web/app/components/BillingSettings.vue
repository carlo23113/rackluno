<script setup lang="ts">
import {
  businessPricing,
  type BusinessPricing,
  type SaveBusinessPricing,
} from '@rackluno/shared'
import { useAccess } from '../stores/access'
const props = defineProps<{ businessId: string }>()
const access = useAccess()
const settings = ref<BusinessPricing>()
const loading = ref(false),
  saving = ref(false),
  editing = ref(false)
const error = ref(''),
  notice = ref('')
const path = '/businesses/' + props.businessId + '/pricing'
const online = ref(true)
let disposed = false
async function refresh() {
  loading.value = true
  error.value = ''
  try {
    const result = businessPricing.parse(await access.floorRequest(path))
    if (!disposed) settings.value = result
  } catch {
    if (!disposed)
      error.value = 'Could not load billing rules. Reconnect and try again.'
  } finally {
    if (!disposed) loading.value = false
  }
}
async function save(command: SaveBusinessPricing) {
  if (saving.value) return
  saving.value = true
  error.value = notice.value = ''
  try {
    await access.floorRequest(path, command)
    editing.value = false
    notice.value = 'Billing rules saved for all branches and tables.'
    await refresh()
  } catch {
    error.value =
      'Could not confirm the change. Close this form, refresh settings and review the current rules before retrying.'
  } finally {
    saving.value = false
  }
}
function connection() {
  online.value = navigator.onLine
  if (online.value && !editing.value) void refresh()
}
onMounted(() => {
  connection()
  window.addEventListener('online', connection)
  window.addEventListener('offline', connection)
})
onUnmounted(() => {
  disposed = true
  window.removeEventListener('online', connection)
  window.removeEventListener('offline', connection)
})
const rounding = {
  SECOND: 'Prorated by second',
  MINUTE: 'Round up to each minute',
  HOUR: 'Round up to each hour',
}
</script>
<template>
  <section class="settings" :aria-busy="loading || saving">
    <div class="floor-head">
      <h2>Billing rules</h2>
      <button :disabled="loading || saving || !online" @click="refresh">
        Refresh settings
      </button>
    </div>
    <p>
      Shared across every branch and table in this business. The rules use each
      table’s hourly rate and apply when a session starts.
    </p>
    <p v-if="!online" role="status">
      Offline. Reconnect to change billing rules.
    </p>
    <p v-if="loading" role="status">Loading billing rules…</p>
    <p v-if="error && !editing" role="alert">{{ error }}</p>
    <p v-if="notice" role="status">{{ notice }}</p>
    <template v-if="settings">
      <dl>
        <div>
          <dt>Billing increment</dt>
          <dd>{{ rounding[settings.pricing.rounding] }}</dd>
        </div>
        <div>
          <dt>Minimum charge</dt>
          <dd>{{ php(settings.pricing.minimum) }}</dd>
        </div>
        <div>
          <dt>Grace period</dt>
          <dd>{{ settings.pricing.graceMinutes }} minutes</dd>
        </div>
        <div>
          <dt>Automatic overtime</dt>
          <dd>{{ settings.pricing.overtime ? 'Enabled' : 'Disabled' }}</dd>
        </div>
        <div>
          <dt>Overtime rate</dt>
          <dd>
            {{
              settings.pricing.overtimeHourly
                ? php(settings.pricing.overtimeHourly) + '/hr'
                : 'Session hourly rate'
            }}
          </dd>
        </div>
        <div>
          <dt>Happy hour</dt>
          <dd>
            {{
              settings.pricing.happyHour
                ? php(settings.pricing.happyHour.hourly) +
                  '/hr · Review schedule in Edit billing rules'
                : 'Disabled'
            }}
          </dd>
        </div>
      </dl>
      <h3>Fixed-price packages</h3>
      <p v-if="!settings.pricing.packages.length">No packages configured.</p>
      <ul v-else>
        <li v-for="pack in settings.pricing.packages" :key="pack.name">
          {{ pack.name }} · {{ pack.minutes }} minutes · {{ php(pack.price) }}
        </li>
      </ul>
      <button
        class="primary"
        :disabled="loading || saving || !online"
        @click="editing = true"
      >
        Edit billing rules
      </button>
      <BillingRules
        v-if="editing"
        :settings="settings"
        :live="online && !loading"
        :saving="saving"
        :error="error"
        @save="save"
        @close="editing = false"
      />
    </template>
  </section>
</template>
<style scoped>
.settings {
  display: grid;
  gap: var(--gap);
  max-width: 68rem;
  min-width: 0;
  padding: var(--pad);
  border: 1px solid var(--edge);
  border-radius: var(--radius);
  background: var(--surface);
}
dl {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr));
  gap: 1rem;
}
dl > div {
  padding: 1rem;
  background: var(--soft);
  border-radius: var(--control-radius);
}
dt {
  font-weight: 600;
  font-size: 0.84rem;
  color: var(--muted);
}
dd {
  margin: 0.3rem 0 0;
  color: var(--ink);
  font-size: 1.05rem;
  font-weight: 650;
}
h3 {
  font-weight: 650;
}
.primary {
  justify-self: start;
}
ul {
  display: grid;
  gap: 0.5rem;
}
</style>
