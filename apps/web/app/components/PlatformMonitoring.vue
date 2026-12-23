<script setup lang="ts">
import { monitoringSnapshot, type MonitoringSnapshot } from '@rackluno/shared'
import { useAccess, ApiError } from '../stores/access'
const access = useAccess()
const snapshot = ref<MonitoringSnapshot>()
const busy = ref(false)
const failed = ref(false)
const format = (date: string) => new Date(date).toLocaleString('en-PH')
let timer: ReturnType<typeof setInterval>
async function refresh() {
  if (busy.value || !access.user?.platformOwner) return
  busy.value = true
  try {
    snapshot.value = monitoringSnapshot.parse(
      await access.floorRequest('/platform/monitoring'),
    )
    failed.value = false
  } catch (error) {
    failed.value = true
    if (error instanceof ApiError && [401, 403].includes(error.status))
      snapshot.value = undefined
  } finally {
    busy.value = false
  }
}
onMounted(() => {
  void refresh()
  timer = setInterval(() => {
    if (!document.hidden) void refresh()
  }, 30000)
  window.addEventListener('online', refresh)
})
onUnmounted(() => {
  clearInterval(timer)
  window.removeEventListener('online', refresh)
})
</script>

<template>
  <section class="monitoring" aria-label="Service health" :aria-busy="busy">
    <div class="spread">
      <p v-if="failed" role="alert">
        Monitoring unavailable. Any visible readings are stale.
      </p>
      <p v-else-if="snapshot" role="status">
        Updated {{ format(snapshot.observedAt) }} · Refreshes every 30 seconds
      </p>
      <p v-else role="status">Checking services…</p>
      <button :disabled="busy" @click="refresh">
        <UIcon name="i-lucide-refresh-cw" />Refresh monitoring
      </button>
    </div>
    <template v-if="snapshot">
      <div class="totals">
        <article class="surface">
          <div><UIcon name="i-lucide-database" />Database</div>
          <strong :class="{ warning: failed || !snapshot.database }">{{
            failed ? 'Unknown' : snapshot.database ? 'Ready' : 'Unavailable'
          }}</strong>
          <small>PostgreSQL connection</small>
        </article>
        <article class="surface">
          <div><UIcon name="i-lucide-activity" />API requests</div>
          <strong>{{ snapshot.requests.toLocaleString() }}</strong
          ><small>{{ snapshot.averageMs }} ms average response</small>
        </article>
        <article class="surface">
          <div><UIcon name="i-lucide-server" />Server errors</div>
          <strong :class="{ warning: snapshot.failures }">{{
            snapshot.failures
          }}</strong
          ><small>{{ snapshot.slow }} requests took at least 1 second</small>
        </article>
        <article class="surface">
          <div><UIcon name="i-lucide-monitor" />Browser errors</div>
          <strong>{{ snapshot.browserErrors }}</strong
          ><small>Reports from signed-in users</small>
        </article>
      </div>
      <article class="surface incidents">
        <h2>Recent errors</h2>
        <p>
          Up to 50 groups since this server started on
          {{ format(snapshot.startedAt) }}. Each reference identifies the latest
          occurrence.
        </p>
        <p v-if="!snapshot.incidents.length" class="empty">
          No errors recorded since startup.
        </p>
        <ul v-else>
          <li
            v-for="entry in snapshot.incidents"
            :key="entry.reference"
            class="spread"
          >
            <div>
              <b>{{ entry.source }} · {{ entry.kind }}</b>
              <p>
                {{ entry.operation }}
                <span v-if="entry.status">· HTTP {{ entry.status }}</span>
              </p>
              <small>Reference {{ entry.reference }}</small>
            </div>
            <div>
              <b
                >{{ entry.occurrences }}
                {{ entry.occurrences === 1 ? 'occurrence' : 'occurrences' }}</b
              >
              <p>{{ format(entry.lastSeen) }}</p>
            </div>
          </li>
        </ul>
      </article>
    </template>
  </section>
</template>
<style scoped>
.monitoring {
  display: grid;
  gap: var(--gap);
  grid-template-columns: minmax(0, 1fr);
}
.monitoring .warning,
.monitoring [role='alert'] {
  color: var(--red);
}
.incidents {
  padding: var(--panel-pad);
}
.incidents > p {
  margin-top: 0.5rem;
}
.incidents li,
.empty {
  padding: 1rem 0;
  border-top: 1px solid var(--edge);
  margin-top: 1rem;
}
.incidents li > div {
  min-width: 0;
}
</style>
