<script setup lang="ts">
import {
  displaySettings,
  type Branch,
  type DisplayCommand,
} from '@rackluno/shared'
import { ApiError, useAccess } from '../stores/access'
const props = defineProps<{ branch: Branch }>()
const access = useAccess()
const endpoint =
  '/businesses/' +
  props.branch.businessId +
  '/branches/' +
  props.branch.id +
  '/display'
const key = ref<string | null>(null)
const busy = ref(false)
const error = ref('')
const notice = ref('')
const link = ref<HTMLInputElement>()
const url = computed(() =>
  key.value ? location.origin + '/display#' + key.value : '',
)
async function load(command?: DisplayCommand) {
  if (busy.value) return
  busy.value = true
  error.value = notice.value = ''
  try {
    key.value = displaySettings.parse(
      await access.floorRequest(endpoint, command),
    ).key
    if (command)
      notice.value = key.value ? 'Display link ready.' : 'Display disabled.'
  } catch (e) {
    error.value =
      e instanceof ApiError && e.status === 409
        ? 'Display settings changed. Reload to see the current link.'
        : 'Display settings unavailable. Check your connection and reload.'
    key.value = null
  } finally {
    busy.value = false
  }
}
function revoke(action: 'replace' | 'disable') {
  if (!key.value) return
  const question =
    action === 'replace'
      ? 'Replace the display link? Existing screens will need the new link.'
      : 'Disable this display? The current link will stop working.'
  if (window.confirm(question)) void load({ action, key: key.value })
}
async function copy() {
  try {
    await navigator.clipboard.writeText(url.value)
    notice.value = 'Link copied.'
  } catch {
    link.value?.select()
    notice.value = 'Copy the selected link using your device.'
  }
}
onMounted(() => load())
</script>
<template>
  <div class="display-settings">
    <h3><UIcon name="i-lucide-monitor" /> Public table display</h3>
    <p v-if="busy" role="status">Updating display…</p>
    <template v-else-if="error"
      ><p role="alert">{{ error }}</p>
      <button @click="load()">Reload display settings</button></template
    >
    <template v-else>
      <p>
        Anyone with the link can see table availability and timers at
        {{ branch.name }} without signing in. Use a signed-out browser on the
        shop monitor.
      </p>
      <template v-if="key">
        <label
          >Display link<input
            ref="link"
            readonly
            :value="url"
            @focus="link?.select()"
        /></label>
        <div class="tools">
          <a :href="url" target="_blank" rel="noopener noreferrer"
            >Open display <UIcon name="i-lucide-arrow-up-right"
          /></a>
          <button @click="copy">Copy link</button>
          <button @click="revoke('replace')" v-if="access.enabled('TIMERS')">
            Replace link
          </button>
          <button @click="revoke('disable')">Disable display</button>
        </div></template
      >
      <button
        v-else-if="access.enabled('TIMERS')"
        @click="load({ action: 'enable', key: null })"
      >
        Enable display
      </button>
      <p v-if="!access.enabled('TIMERS')">
        The display requires table timers on your plan.
      </p>
      <p role="status">{{ notice }}</p>
    </template>
  </div>
</template>
<style scoped>
.display-settings {
  display: grid;
  gap: 0.8rem;
  min-width: 0;
  padding-top: var(--gap);
  border-top: 1px solid var(--edge);
}
h3,
a,
.tools {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  flex-wrap: wrap;
}
h3 {
  font-size: 1.15rem;
  font-weight: 700;
}
.iconify {
  color: var(--accent);
}
p {
  color: var(--muted);
}
a {
  background: var(--accent);
  color: var(--on-accent);
  padding: 0.65rem 0.95rem;
  min-height: 46px;
  border-radius: var(--control-radius);
  font-weight: 650;
}
a .iconify {
  color: inherit;
}
</style>
