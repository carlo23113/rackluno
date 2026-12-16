<script setup lang="ts">
import { useAccess } from '../stores/access'
const access = useAccess()
const email = ref('')
const password = ref('')
</script>
<template>
  <main class="login">
    <section class="felt" aria-hidden="true">
      <div class="line" />
      <div class="ball eight"><span>8</span></div>
      <div class="ball one"><span>1</span></div>
      <div class="ball cue" />
      <div class="caption">RackLuno &nbsp; / &nbsp; Billiards</div>
    </section>
    <form @submit.prevent="access.login(email.trim(), password)">
      <div>
        <p class="kicker">Staff access</p>
        <h1>Sign in</h1>
        <p>Use your work account to open a branch.</p>
      </div>
      <label
        >Email address<input
          v-model="email"
          type="email"
          autocomplete="username"
          required
          placeholder="you@example.com"
      /></label>
      <label
        >Password<input
          v-model="password"
          type="password"
          autocomplete="current-password"
          required
          maxlength="256"
      /></label>
      <p v-if="access.error" role="alert">{{ access.error }}</p>
      <button class="primary" :disabled="access.busy">
        {{ access.busy ? 'Signing in…' : 'Sign in' }}
        <UIcon name="i-lucide-arrow-right" />
      </button>
    </form>
  </main>
</template>
