<script setup lang="ts">
import {
  availabilityResult,
  outsideHours,
  type AvailabilityResult,
} from '@rackluno/shared'
import { ApiError, useAccess } from '../stores/access'

const props = defineProps<{
  path: string
  tableId: string
  start: string
  end: string
  now: number
}>()
const emit = defineEmits<{ choose: [id: string] }>()
const access = useAccess()
const result = shallowRef<AvailabilityResult>()
const error = ref('')
const revision = ref(0)
const from = computed(() => Date.parse(props.start + '+08:00'))
const to = computed(() => Date.parse(props.end + '+08:00'))
const complete = computed(() => !!(props.tableId && props.start && props.end))
const valid = computed(() => from.value > props.now && to.value > from.value)
const url = computed(() => {
  if (!complete.value || !valid.value) return ''
  const query = new URLSearchParams({
    tableId: props.tableId,
    startsAt: new Date(from.value).toISOString(),
    endsAt: new Date(to.value).toISOString(),
  })
  return props.path + '/availability?' + query
})
const ready = computed(() => !!url.value && result.value?.conflict === null)
function refresh() {
  revision.value++
}
defineExpose({ ready, refresh })

// Ignore an older response if the operator edits the interval mid-request.
watch(
  [url, revision],
  ([path], _, cleanup) => {
    error.value = ''
    result.value = undefined
    if (!path) return
    let cancelled = false
    const timer = window.setTimeout(async () => {
      try {
        const data = availabilityResult.parse(await access.floorRequest(path))
        if (!cancelled) result.value = data
      } catch (e) {
        if (cancelled) return
        const status = e instanceof ApiError ? e.status : 0
        error.value =
          status === 422
            ? outsideHours
            : status === 404
              ? 'Table unavailable. Choose another table.'
              : status === 400
                ? 'Choose a future start and a later end.'
                : 'Could not check availability. Check your connection.'
      }
    }, 250)
    cleanup(() => {
      cancelled = true
      window.clearTimeout(timer)
    })
  },
  { immediate: true, flush: 'sync' },
)
onMounted(() => {
  window.addEventListener('online', refresh)
  window.addEventListener('focus', refresh)
})
onUnmounted(() => {
  window.removeEventListener('online', refresh)
  window.removeEventListener('focus', refresh)
})
</script>
<template>
  <div v-if="complete" class="availability" role="status" aria-live="polite">
    <span v-if="!valid"
      >Choose a future start and a later end in Manila time.</span
    >
    <template v-else-if="error">
      <span>{{ error }}</span>
      <button type="button" @click="refresh">Check again</button>
    </template>
    <span v-else-if="!result">Checking availability…</span>
    <strong v-else-if="!result.conflict"
      >Available for the selected time</strong
    >
    <template v-else>
      <span v-if="result.conflict.kind === 'maintenance'"
        >This table is under maintenance.</span
      >
      <span v-else-if="result.conflict.kind === 'reservation'">
        Already reserved from {{ localStamp(result.conflict.startsAt) }} to
        {{ localStamp(result.conflict.endsAt) }} Manila time.
      </span>
      <span v-else-if="result.conflict.endsAt"
        >A walk-in is playing until
        {{ localStamp(result.conflict.endsAt) }} Manila time.</span
      >
      <span v-else>An open-time walk-in has no fixed end.</span>
      <template v-if="result.alternatives.length">
        <strong>Other tables for this time</strong>
        <div class="choices">
          <button
            v-for="t in result.alternatives"
            :key="t.id"
            type="button"
            @click="emit('choose', t.id)"
          >
            Use {{ t.name }}
          </button>
        </div>
      </template>
      <span v-else>No other table is available for this time.</span>
      <button type="button" @click="refresh">Check again</button>
    </template>
  </div>
</template>
<style scoped>
.availability {
  display: grid;
  gap: 0.6rem;
  padding: var(--gap);
  background: var(--tint);
  border-radius: var(--control-radius);
  overflow-wrap: anywhere;
}
.choices {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}
.choices button {
  max-width: 100%;
  white-space: normal;
}
</style>
