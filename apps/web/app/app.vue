<script setup lang="ts">
import { useAccess } from './stores/access'
const access = useAccess()
const mode = useColorMode()
const online = ref(true)
function reconnect() {
  online.value = navigator.onLine
  if (online.value && location.pathname === '/') void access.reload()
}
onMounted(() => {
  online.value = navigator.onLine
  window.addEventListener('online', reconnect)
  window.addEventListener('offline', reconnect)
})
onUnmounted(() => {
  window.removeEventListener('online', reconnect)
  window.removeEventListener('offline', reconnect)
})
</script>
<template>
  <UApp>
    <header>
      <AppLogo />
      <div class="actions">
        <UButton
          color="neutral"
          variant="ghost"
          aria-label="Toggle theme"
          :icon="mode.value === 'dark' ? 'i-lucide-sun' : 'i-lucide-moon'"
          @click="mode.preference = mode.value === 'dark' ? 'light' : 'dark'"
        />
        <button
          v-if="access.user"
          :disabled="access.busy"
          @click="access.logout"
        >
          Sign out
        </button>
      </div>
    </header>
    <p v-if="!online" role="alert">Offline · Waiting for connection</p>
    <NuxtPage />
  </UApp>
</template>
