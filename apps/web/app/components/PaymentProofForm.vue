<script setup lang="ts">
import { paymentMethods, proofSize, proofFields } from '@rackluno/shared'
import { ApiError, useAccess } from '../stores/access'
const props = defineProps<{
  businessId: string
  invoiceId: string
  version: number
}>()
const emit = defineEmits<{ submitted: [] }>()
const access = useAccess()
const method = ref('')
const reference = ref('')
const file = shallowRef<File>()
const preview = ref('')
const busy = ref(false)
const error = ref('')
function clear() {
  if (preview.value) URL.revokeObjectURL(preview.value)
  preview.value = ''
  file.value = undefined
}
onUnmounted(clear)
function select(event: Event) {
  clear()
  error.value = ''
  const input = event.target as HTMLInputElement
  const image = input.files?.[0]
  if (!image) return
  if (
    !['image/jpeg', 'image/png', 'image/webp'].includes(image.type) ||
    image.size > proofSize
  ) {
    error.value = 'Choose a PNG, JPEG or WebP screenshot up to 5 MB.'
    input.value = ''
    return
  }
  file.value = image
  preview.value = URL.createObjectURL(image)
}
async function submit() {
  if (busy.value || !file.value) return
  const fields = {
    method: method.value,
    reference: reference.value,
    subscriptionVersion: String(props.version),
  }
  if (!proofFields.safeParse(fields).success) {
    error.value =
      'Choose a method and enter a reference of 3–80 characters using letters, numbers, spaces or . _ / -'
    return
  }
  const body = new FormData()
  for (const [key, value] of Object.entries(fields)) body.set(key, value)
  body.set('screenshot', file.value, 'proof')
  busy.value = true
  error.value = ''
  try {
    await access.floorRequest(
      '/subscriptions/' +
        props.businessId +
        '/invoices/' +
        props.invoiceId +
        '/proofs',
      body,
    )
    clear()
    emit('submitted')
  } catch (e) {
    const code = e instanceof ApiError ? e.status : 0
    error.value =
      code === 409
        ? 'The reference may already be in use or the invoice has changed. Refresh access and check before resubmitting.'
        : code === 400 || code === 413
          ? 'Check the reference and upload a valid screenshot up to 5 MB and 16 megapixels.'
          : 'Could not confirm submission. Check your connection and refresh access.'
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <form class="proof" @submit.prevent="submit">
    <fieldset :disabled="busy">
      <h3>Submit proof of payment</h3>
      <p>
        Pay the full invoice using the payment details provided by the platform
        administrator. Upload your receipt after the transfer.
      </p>
      <label
        >Payment method<select v-model="method" required>
          <option value="" disabled>Choose a method</option>
          <option v-for="m in paymentMethods" :key="m">{{ m }}</option>
        </select></label
      >
      <label
        >Reference number<input
          v-model.trim="reference"
          autocomplete="off"
          required
          minlength="3"
          maxlength="80"
          placeholder="Transaction reference"
      /></label>
      <label
        >Payment screenshot<input
          type="file"
          required
          accept="image/png,image/jpeg,image/webp"
          @change="select"
      /></label>
      <small
        >PNG, JPEG or WebP · Up to 5 MB. Show the recipient, amount, date and
        reference. Hide balances and unrelated personal information.</small
      >
      <img v-if="preview" :src="preview" alt="Selected payment screenshot" />
      <p v-if="error" role="alert">{{ error }}</p>
      <button class="primary" :disabled="!file">
        {{ busy ? 'Submitting…' : 'Submit payment for review' }}
      </button>
    </fieldset>
  </form>
</template>
<style scoped>
.proof {
  background: var(--paper);
  border-radius: var(--radius);
  padding: var(--tile-gap);
  min-width: 0;
}
.proof fieldset {
  display: grid;
  gap: 0.9rem;
  min-width: 0;
}
input,
select,
label {
  min-width: 0;
  max-width: 100%;
}
img {
  max-width: 100%;
  max-height: 16rem;
  object-fit: contain;
}
</style>
