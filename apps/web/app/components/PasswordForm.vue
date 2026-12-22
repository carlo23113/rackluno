<script setup lang="ts">
import { newPassword } from '@rackluno/shared'
import { ApiError, useAccess } from '../stores/access'
const props = defineProps<{ token?: string }>()
const emit = defineEmits<{ cancel: []; busy: [boolean] }>()
const access = useAccess()
const current = ref('')
const password = ref('')
const confirm = ref('')
const error = ref('')
const busy = ref(false)
const show = ref(false)
const expired = ref(false)
async function save() {
  if (busy.value || expired.value) return
  if (!newPassword.safeParse(password.value).success) {
    error.value = 'Use 16 to 256 characters.'
    return
  }
  if (password.value !== confirm.value) {
    error.value = 'The passwords do not match.'
    return
  }
  if (!props.token && current.value === password.value) {
    error.value = 'Choose a different password.'
    return
  }
  busy.value = true
  emit('busy', true)
  error.value = ''
  try {
    if (props.token)
      await access.floorRequest('/auth/reset-password', {
        token: props.token,
        newPassword: password.value,
      })
    else
      await access.floorRequest('/auth/change-password', {
        currentPassword: current.value,
        newPassword: password.value,
      })
    sessionStorage.setItem('password-updated', 'yes')
    location.replace('/sign-in')
  } catch (e) {
    const status = e instanceof ApiError ? e.status : 0
    expired.value = !!props.token && status === 400
    error.value = expired.value
      ? 'This link is invalid, expired or already used.'
      : status === 403
        ? props.token
          ? 'Choose a different password.'
          : 'Current password is incorrect.'
        : status === 429
          ? 'Too many attempts. Wait a minute and try again.'
          : 'Could not confirm the update. Try signing in again.'
    current.value = ''
    busy.value = false
    emit('busy', false)
  }
}
</script>
<template>
  <form @submit.prevent="save">
    <div>
      <div v-if="token" class="sign-in-mark">
        <UIcon name="i-lucide-key-round" />
      </div>
      <h1 id="password-title">
        {{ token ? 'Reset password' : 'Change password' }}
      </h1>
      <p>Use 16 to 256 characters. You’ll be signed out on all devices.</p>
    </div>
    <template v-if="!expired">
      <label v-if="!token"
        >Current password<input
          autofocus
          v-model="current"
          autocomplete="current-password"
          required
          maxlength="256"
          :type="show ? 'text' : 'password'"
      /></label>
      <label
        >New password<input
          v-model="password"
          autocomplete="new-password"
          required
          minlength="16"
          maxlength="256"
          :type="show ? 'text' : 'password'"
      /></label>
      <label
        >Confirm new password<input
          v-model="confirm"
          autocomplete="new-password"
          required
          minlength="16"
          maxlength="256"
          :type="show ? 'text' : 'password'"
      /></label>
      <label class="reveal"
        ><input v-model="show" type="checkbox" />Show passwords</label
      >
    </template>
    <p v-if="error" role="alert">{{ error }}</p>
    <NuxtLink v-if="expired" class="password-link" to="/forgot-password"
      >Request another link</NuxtLink
    >
    <button v-else class="primary" :disabled="busy">
      {{ busy ? 'Saving…' : 'Update password' }}
    </button>
    <NuxtLink v-if="token" class="password-link" to="/sign-in"
      >Back to sign in</NuxtLink
    >
    <button v-else type="button" :disabled="busy" @click="emit('cancel')">
      Cancel
    </button>
  </form>
</template>
<style scoped>
.reveal {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 0.6rem;
  cursor: pointer;
  min-height: 44px;
}
.reveal input[type='checkbox'] {
  min-height: 0;
  height: 1.2rem;
  width: 1.2rem;
}
</style>
