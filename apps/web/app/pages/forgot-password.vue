<script setup lang="ts">
import { forgotPassword } from '@rackluno/shared'
import { ApiError, useAccess } from '../stores/access'
useHead({ title: 'Forgot password · RackLuno' })
const access = useAccess()
const email = ref('')
const error = ref('')
const sent = ref(false)
const busy = ref(false)
async function submit() {
  if (busy.value) return
  const input = forgotPassword.safeParse({ email: email.value.trim() })
  if (!input.success) {
    error.value = 'Enter a valid email address.'
    return
  }
  error.value = ''
  busy.value = true
  try {
    await access.floorRequest('/auth/forgot-password', input.data)
    sent.value = true
  } catch (e) {
    error.value =
      e instanceof ApiError && e.status === 429
        ? 'Too many requests. Wait a minute and try again.'
        : 'Could not request a link. Try again later or contact your administrator.'
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <main class="login">
    <div class="felt"><ClubArtwork /><AppLogo /></div>
    <form @submit.prevent="submit">
      <div>
        <div class="sign-in-mark"><UIcon name="i-lucide-mail" /></div>
        <h1>{{ sent ? 'Check your email' : 'Forgot password?' }}</h1>
        <p v-if="sent" role="status">
          If an account matches that address, we’ll email a reset link. It
          expires in 15 minutes. Check your spam folder too.
        </p>
        <p v-else>Enter your account email to request a password reset link.</p>
      </div>
      <template v-if="!sent">
        <label
          >Email address<input
            v-model="email"
            type="email"
            required
            autocomplete="username"
            maxlength="254"
            placeholder="you@example.com"
        /></label>
        <p v-if="error" role="alert">{{ error }}</p>
        <button class="primary" :disabled="busy">
          {{ busy ? 'Sending…' : 'Send reset link' }}
        </button>
      </template>
      <button v-else type="button" @click="sent = false">
        Try another email
      </button>
      <NuxtLink class="password-link" to="/sign-in">Back to sign in</NuxtLink>
    </form>
  </main>
</template>
