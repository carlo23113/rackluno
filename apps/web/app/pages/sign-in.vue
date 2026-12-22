<script setup lang="ts">
import { useAccess } from '../stores/access'
const access = useAccess()
const email = ref('')
const password = ref('')
const visible = ref(false)
</script>
<template>
  <main class="login">
    <div class="felt"><ClubArtwork /><AppLogo /></div>
    <form @submit.prevent="access.login(email.trim(), password)">
      <div>
        <div class="sign-in-mark"><UIcon name="i-lucide-lock-keyhole" /></div>
        <h1>Welcome back</h1>
        <p>Sign in to your RackLuno account.</p>
      </div>
      <div>
        <label for="email">Email address</label>
        <div class="field">
          <UIcon name="i-lucide-mail" /><input
            id="email"
            v-model="email"
            type="email"
            autocomplete="username"
            required
            maxlength="254"
            placeholder="you@example.com"
          />
        </div>
      </div>
      <div>
        <label for="password">Password</label>
        <div class="field">
          <UIcon name="i-lucide-lock-keyhole" /><input
            id="password"
            v-model="password"
            :type="visible ? 'text' : 'password'"
            placeholder="Enter your password"
            autocomplete="current-password"
            required
            maxlength="256"
          />
          <button
            type="button"
            :aria-label="visible ? 'Hide password' : 'Show password'"
            @click="visible = !visible"
          >
            <UIcon :name="visible ? 'i-lucide-eye-off' : 'i-lucide-eye'" />
          </button>
        </div>
      </div>
      <p v-if="access.error" role="alert">{{ access.error }}</p>
      <button class="primary" :disabled="access.busy">
        {{ access.busy ? 'Signing in…' : 'Sign in'
        }}<UIcon name="i-lucide-arrow-right" />
      </button>
    </form>
  </main>
</template>
