<script setup lang="ts">
import { proofImage, type Tenant, type ProofSummary } from '@rackluno/shared'
import { useAccess, ApiError } from '../stores/access'
const props = defineProps<{
  tenant: Tenant
  invoice: Tenant['invoices'][number]
  proof: ProofSummary
}>()
const emit = defineEmits<{ reviewed: [] }>()
const access = useAccess()
const dialog = ref<HTMLDialogElement>()
const image = ref<ReturnType<typeof proofImage.parse>>()
const reason = ref('')
const error = ref('')
const busy = ref(false)
const verified = ref(false)
const loaded = ref(false)
const zoom = ref(false)
async function open() {
  dialog.value?.showModal()
  reason.value = error.value = ''
  verified.value = loaded.value = zoom.value = false
  busy.value = true
  try {
    image.value = proofImage.parse(
      await access.floorRequest('/platform/proofs/' + props.proof.id),
    )
  } catch {
    error.value = 'Unable to open screenshot. Close and retry.'
  } finally {
    busy.value = false
  }
}
async function decide(action: 'REJECT' | 'APPROVE') {
  if (
    busy.value ||
    !loaded.value ||
    !reason.value.trim() ||
    (action === 'APPROVE' && !verified.value)
  )
    return
  busy.value = true
  try {
    await access.floorRequest('/platform', {
      action,
      proofId: props.proof.id,
      invoiceId: props.invoice.id,
      businessId: props.tenant.id,
      subscriptionVersion: props.tenant.subscriptionVersion,
      reason: reason.value.trim(),
    })
    dialog.value?.close()
    emit('reviewed')
  } catch (e) {
    error.value =
      e instanceof ApiError && e.status === 409
        ? 'The invoice, plan or subscription has changed. Close and refresh before reviewing again.'
        : 'Could not confirm the decision. Refresh the invoice before retrying.'
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <button class="primary" @click="open">
    {{ proof.status === 'PENDING' ? 'Review payment' : 'View proof' }}
  </button>
  <dialog
    ref="dialog"
    aria-label="Payment review"
    @close="image = undefined"
    @cancel="busy && $event.preventDefault()"
  >
    <div class="review">
      <div class="spread">
        <h2>Payment review</h2>
        <button :disabled="busy" @click="dialog?.close()">Close</button>
      </div>
      <strong>{{ tenant.name }} · {{ php(invoice.amount) }}</strong>
      <p>{{ invoice.plan }} · {{ invoice.cycle }} · Due {{ invoice.due }}</p>
      <p>
        {{ proof.method }} · {{ localStamp(proof.submittedAt) }} ·
        {{ proof.status }}
      </p>
      <p v-if="busy" role="status">Processing…</p>
      <p v-if="error" role="alert">{{ error }}</p>
      <template v-if="image">
        <div>
          Submitted by {{ image.submittedBy }}<br />Reference number
          <strong>{{ image.reference }}</strong>
        </div>
        <button @click="zoom = !zoom">
          {{ zoom ? 'Fit screenshot' : 'Enlarge screenshot' }}
        </button>
        <div class="photo" tabindex="0">
          <img
            :class="{ zoom }"
            :src="'data:image/jpeg;base64,' + image.jpeg"
            alt="Payment screenshot"
            @load="loaded = true"
            @error="error = 'Image unavailable. Close and retry.'"
          />
        </div>
        <p v-if="proof.rejection">{{ proof.rejection }}</p>
        <template v-if="proof.status === 'PENDING'">
          <p v-if="invoice.requestedPlanId">
            Approval activates {{ invoice.plan }} for this tenant.
          </p>
          <label
            >Review reason<input
              v-model.trim="reason"
              maxlength="160"
              placeholder="Required · visible to tenant on rejection"
              :disabled="busy"
          /></label>
          <label class="check"
            ><input type="checkbox" v-model="verified" :disabled="busy" />I
            verified the reference and full amount in the receiving
            account.</label
          >
          <div class="tools">
            <button
              class="danger"
              :disabled="busy || !reason || !loaded"
              @click="decide('REJECT')"
            >
              Reject payment</button
            ><button
              class="primary"
              :disabled="busy || !reason || !verified || !loaded"
              @click="decide('APPROVE')"
            >
              Approve payment
            </button>
          </div>
        </template>
      </template>
    </div>
  </dialog>
</template>
<style scoped>
.review {
  display: grid;
  gap: 0.85rem;
  overflow-wrap: anywhere;
  min-width: 0;
}
.review > * {
  min-width: 0;
}
.photo {
  overflow: auto;
  max-height: 44vh;
  background: var(--paper);
  border-radius: var(--radius);
}
.photo img {
  margin: auto;
  max-width: 100%;
  max-height: 44vh;
  object-fit: contain;
}
.photo .zoom {
  max-width: none;
  max-height: none;
}
.check {
  display: flex;
  gap: 0.6rem;
  align-items: center;
}
.check input {
  width: 1.2rem;
  min-height: 1.2rem;
  flex-shrink: 0;
}
</style>
