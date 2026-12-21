<script setup lang="ts">
import {
  bookingCommand,
  type Branch,
  type DirectoryUser,
} from '@rackluno/shared'
import { ApiError, useAccess } from '../stores/access'
const props = defineProps<{ branch: Branch }>()
const emit = defineEmits<{ created: [email: string]; updated: [] }>()
const access = useAccess()
const modal = ref<HTMLDialogElement>()
const customer = ref<DirectoryUser>()
const email = ref('')
const password = ref('')
const discount = ref(0)
const reason = ref('')
const error = ref('')
const busy = ref(false)
async function open(user?: DirectoryUser) {
  customer.value = user
  discount.value = user?.discountPercent ?? 0
  email.value = password.value = reason.value = error.value = ''
  await nextTick()
  modal.value?.showModal()
}
defineExpose({ open })
async function save() {
  if (busy.value) return
  const fields = { reason: reason.value, discountPercent: discount.value }
  const command = bookingCommand.safeParse(
    customer.value
      ? { action: 'discount', customerId: customer.value.userId, ...fields }
      : {
          action: 'enroll',
          email: email.value,
          password: password.value,
          ...fields,
        },
  )
  if (!command.success) {
    error.value =
      'Check the required fields and enter a whole discount from 0 to 100.'
    return
  }
  busy.value = true
  error.value = ''
  try {
    const branch = props.branch
    await access.floorRequest(
      '/businesses/' +
        branch.businessId +
        '/branches/' +
        branch.id +
        '/bookings',
      command.data,
    )
    modal.value?.close()
    if (command.data.action === 'enroll') emit('created', command.data.email)
    else emit('updated')
  } catch (e) {
    error.value =
      e instanceof ApiError && e.status === 409
        ? 'That email is unavailable. Choose another address.'
        : 'Could not confirm this change. Refresh the directory before retrying.'
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <dialog
    ref="modal"
    aria-labelledby="customer-title"
    @cancel="busy && $event.preventDefault()"
    @close="password = ''"
  >
    <form @submit.prevent="save">
      <fieldset :disabled="busy">
        <div class="floor-head">
          <h3 id="customer-title">
            {{ customer ? 'Change membership' : 'Create customer account' }}
          </h3>
          <button type="button" aria-label="Close" @click="modal?.close()">
            <UIcon name="i-lucide-x" />
          </button>
        </div>
        <strong v-if="customer">{{ customer.email }}</strong>
        <template v-else>
          <label
            >Customer email<input
              v-model.trim="email"
              type="email"
              required
              maxlength="254"
              autocomplete="off"
          /></label>
          <label
            >New password (16+ characters)<input
              v-model="password"
              type="password"
              autocomplete="new-password"
              required
              minlength="16"
              maxlength="256"
          /></label>
        </template>
        <label v-if="access.enabled('MEMBERSHIPS')"
          >{{ customer ? 'New' : 'Initial' }} discount (%)<input
            v-model.number="discount"
            type="number"
            min="0"
            max="100"
            required
        /></label>
        <p v-if="access.enabled('MEMBERSHIPS')">
          Applies to new table sessions at all branches. Enter 0 to remove the
          discount.
        </p>
        <label
          >{{ customer ? 'Change' : 'Enrollment' }} reason<input
            v-model.trim="reason"
            required
            maxlength="160"
        /></label>
        <p v-if="error" role="alert">{{ error }}</p>
        <button class="primary" :disabled="!reason">
          {{
            busy ? 'Saving…' : customer ? 'Update discount' : 'Create account'
          }}
        </button>
      </fieldset>
    </form>
  </dialog>
</template>
<style scoped>
dialog {
  width: min(92vw, 30rem);
  margin: auto;
  color: var(--ink);
  background: var(--surface);
  max-height: 90dvh;
  border: 1px solid var(--edge);
  border-radius: var(--radius);
  box-shadow: var(--shadow);
  overflow-wrap: anywhere;
}
dialog::backdrop {
  background: #061e238c;
  backdrop-filter: blur(5px);
}
h3 {
  font-size: 1.15rem;
  font-weight: 700;
}
</style>
