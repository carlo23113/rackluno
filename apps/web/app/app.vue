<script setup lang="ts">
import { useAccess } from './stores/access'
const access = useAccess()
const route = useRoute()
const publicScreen = computed(() => route.name === 'display')
const mode = useColorMode()
const online = ref(true)
const folded = ref(false)
const clock = ref(new Date())
const passwordDialog = ref<HTMLDialogElement>()
const changing = ref(false)
const savingPassword = ref(false)
function openPassword() {
  changing.value = true
  nextTick(() => passwordDialog.value?.showModal())
}
const manila = new Intl.DateTimeFormat('en-PH', {
  timeZone: 'Asia/Manila',
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
})
let ticker: ReturnType<typeof setInterval>
function toggleNavigation() {
  folded.value = !folded.value
  sessionStorage.setItem('rackluno:folded', String(folded.value))
}
function reconnect() {
  online.value = navigator.onLine
  if (online.value && ['/', '/branches', '/users'].includes(location.pathname))
    void access.reload()
}
onMounted(() => {
  folded.value = sessionStorage.getItem('rackluno:folded') === 'true'
  ticker = setInterval(() => (clock.value = new Date()), 15000)
  online.value = navigator.onLine
  window.addEventListener('online', reconnect)
  window.addEventListener('offline', reconnect)
})
onUnmounted(() => {
  clearInterval(ticker)
  window.removeEventListener('online', reconnect)
  window.removeEventListener('offline', reconnect)
})
</script>
<template>
  <UApp>
    <header v-if="!publicScreen" :class="{ guest: !access.user, folded }">
      <template v-if="access.user">
        <AppLogo />
        <button
          class="icon-btn nav-toggle"
          :aria-expanded="!folded"
          :aria-label="folded ? 'Show sidebar' : 'Hide sidebar'"
          :title="folded ? 'Show sidebar' : 'Hide sidebar'"
          @click="toggleNavigation"
        >
          <UIcon name="i-lucide-panel-left" />
        </button>
        <h1>
          {{ access.user.platformOwner ? 'Platform' : access.membership?.name }}
        </h1>
        <span
          v-if="folded && access.selected && !access.user.platformOwner"
          class="current-branch"
          ><UIcon name="i-lucide-map-pin" />{{ access.selected.name }}</span
        >
      </template>
      <div class="actions">
        <time
          v-if="access.user"
          class="manila"
          :datetime="clock.toISOString()"
          title="Manila time"
          ><UIcon name="i-lucide-clock-3" />{{ manila.format(clock) }}</time
        >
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
            title="Change password"
            aria-label="Change password"
            :disabled="access.busy"
            @click="openPassword"
          >
            <UIcon name="i-lucide-key-round" />
          </button>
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
    <p v-if="!online && !publicScreen" class="offline" role="alert">
      Offline · Waiting for connection
    </p>
    <dialog
      v-if="access.user && !publicScreen"
      ref="passwordDialog"
      class="password-dialog"
      aria-labelledby="password-title"
      @close="changing = false"
      @cancel="savingPassword && $event.preventDefault()"
    >
      <PasswordForm
        v-if="changing"
        @busy="savingPassword = $event"
        @cancel="passwordDialog?.close()"
      />
    </dialog>
    <NuxtPage />
  </UApp>
</template>
