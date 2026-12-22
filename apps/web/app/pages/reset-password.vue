<script setup lang="ts">
import { passwordResetToken } from '@rackluno/shared'
useHead({
  title: 'Reset password · RackLuno',
  meta: [
    { name: 'referrer', content: 'no-referrer' },
    { name: 'robots', content: 'noindex,nofollow' },
  ],
})
const token = ref('')
onMounted(() => {
  const fragment = location.hash
  if (fragment.startsWith('#reset-')) token.value = fragment.slice(7)
  history.replaceState(history.state, '', location.pathname)
})
</script>
<template>
  <main class="login">
    <div class="felt"><ClubArtwork /><AppLogo /></div>
    <PasswordForm
      v-if="passwordResetToken.safeParse(token).success"
      :token="token"
    />
    <form v-else @submit.prevent>
      <div>
        <h1>Reset link unavailable</h1>
        <p>Open the complete link from your email or request a new one.</p>
      </div>
      <NuxtLink class="password-link" to="/forgot-password"
        >Request another link</NuxtLink
      >
      <NuxtLink class="password-link" to="/sign-in">Back to sign in</NuxtLink>
    </form>
  </main>
</template>
