<script setup lang="ts">
import { useAccess } from './stores/access'
const access = useAccess()
const mode = useColorMode()
const online = ref(true)
function reconnect() {
  online.value = navigator.onLine
  if (online.value && ['/', '/branches', '/users'].includes(location.pathname))
    void access.reload()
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
    <header :class="{ guest: !access.user }">
      <template v-if="access.user">
        <AppLogo />
        <h1>
          {{ access.user.platformOwner ? 'Platform' : access.membership?.name }}
        </h1>
      </template>
      <div class="actions">
        <button
          v-if="access.user"
          class="icon-btn"
          :disabled="access.busy"
          title="Refresh permissions"
          aria-label="Refresh permissions"
          @click="access.reload()"
        >
          <UIcon name="i-lucide-refresh-cw" />
        </button>
        <button
          class="icon-btn"
          aria-label="Toggle theme"
          title="Toggle theme"
          @click="mode.preference = mode.value === 'dark' ? 'light' : 'dark'"
        >
          <UIcon
            :name="mode.value === 'dark' ? 'i-lucide-sun' : 'i-lucide-moon'"
          />
        </button>
        <template v-if="access.user">
          <div class="identity">
            <span class="avatar" aria-hidden="true">{{
              access.user.email.slice(0, 1).toUpperCase()
            }}</span>
            <div>
              <strong>{{ access.user.email }}</strong
              ><span class="role">{{
                access.user.platformOwner
                  ? 'Platform owner'
                  : access.membership?.role.toLowerCase()
              }}</span>
            </div>
          </div>
          <button
            class="icon-btn"
            aria-label="Sign out"
            title="Sign out"
            :disabled="access.busy"
            @click="access.logout"
          >
            <UIcon name="i-lucide-log-out" />
          </button>
        </template>
      </div>
    </header>
    <p v-if="!online" class="offline" role="alert">
      Offline · Waiting for connection
    </p>
    <NuxtPage />
  </UApp>
</template>
