<script setup lang="ts">
import {
  posCommand,
  posResult,
  register,
  receipt,
  type Branch,
  type Register,
  type PosCommand,
  type Receipt,
  type FloorTable,
} from '@rackluno/shared'
import { ApiError, useAccess } from '../stores/access'

const props = defineProps<{
  branch: Branch
  tables: FloorTable[]
  live: boolean
  manage: boolean
  staff: boolean
  page?: boolean
  display: (table: FloorTable) => { fee: number }
}>()
const emit = defineEmits<{ refresh: [] }>()
const endpoint =
  '/businesses/' +
  props.branch.businessId +
  '/branches/' +
  props.branch.id +
  '/pos'
const access = useAccess()
const modal = ref<HTMLDialogElement>()
const state = ref<Register>()
const sale = ref<Receipt>()
const sessionId = ref('')
const table = computed(() =>
  props.tables.find((t) => t.play?.id === sessionId.value),
)
const busy = ref(false)
const error = ref('')
const notice = ref('')
const name = ref('')
const price = ref('')
const purchaseCost = ref('')
const openingStock = ref(0)
const reason = ref('')
const lookup = ref('')
let generation = 0
const registerError = ref(false)
async function load() {
  const seq = ++generation
  try {
    const data = register.parse(await access.floorRequest(endpoint))
    if (seq === generation) {
      state.value = data
      registerError.value = false
    }
  } catch {
    if (seq !== generation) return
    if (!props.page) state.value = undefined
    registerError.value = true
  }
}
function open(id = '') {
  if (busy.value) return
  sessionId.value = id
  error.value =
    notice.value =
    reason.value =
    name.value =
    price.value =
    purchaseCost.value =
    lookup.value =
      ''
  sale.value = undefined
  if (!props.page) state.value = undefined
  openingStock.value = 0
  modal.value?.showModal()
  void load()
}
defineExpose({ open, load, command, state, busy, error, notice, registerError })
onMounted(() => {
  if (props.page) void load()
})
watch(
  () => props.tables,
  () => {
    if ((props.page || modal.value?.open) && !busy.value) void load()
  },
)
async function command(cmd: PosCommand) {
  if (busy.value || !props.live) return
  error.value = notice.value = ''
  if (!posCommand.safeParse(cmd).success) {
    error.value = 'Check the amounts and required fields.'
    return
  }
  busy.value = true
  try {
    const result = posResult.parse(await access.floorRequest(endpoint, cmd))
    if (result.receipt) {
      sale.value = result.receipt
      if (!modal.value?.open) modal.value?.showModal()
    }
    const messages = {
      menu: 'Menu item added.',
      open: 'Shift opened.',
      close: 'Shift reconciled.',
      order: 'Item added.',
      void: 'Item voided.',
      refund: 'Full refund recorded.',
      checkout: 'Payment recorded.',
      counter: 'Payment recorded.',
      basket: 'Items added to bill.',
    }
    notice.value = messages[cmd.action]
    openingStock.value = 0
    reason.value = name.value = price.value = purchaseCost.value = ''
    return true
  } catch (e) {
    const status = e instanceof ApiError ? e.status : 0
    error.value =
      status === 400
        ? 'Check the amounts and required fields.'
        : status === 403
          ? 'You do not have permission.'
          : status === 409 || status === 404
            ? 'The record changed or is unavailable. Review the current register.'
            : 'Action unconfirmed. Check the bill and recent receipts before retrying.'
  } finally {
    await load()
    busy.value = false
    emit('refresh')
  }
}
async function showReceipt(id: string) {
  if (busy.value) return
  busy.value = true
  notice.value = error.value = reason.value = ''
  try {
    sale.value = receipt.parse(
      await access.floorRequest(
        endpoint + '/receipts/' + encodeURIComponent(id),
      ),
    )
  } catch {
    error.value =
      'Receipt unavailable. Check its number and your branch access.'
  } finally {
    busy.value = false
  }
}
function print() {
  window.print()
}
</script>
<template>
  <dialog
    ref="modal"
    @close="sale = undefined"
    class="pos"
    aria-labelledby="pos-title"
    @cancel="busy && $event.preventDefault()"
  >
    <div class="floor-head">
      <h2 id="pos-title">
        {{
          sale ? 'Receipt' : sessionId ? (table?.name ?? 'Bill') : 'Register'
        }}
      </h2>
      <button
        :disabled="busy"
        aria-label="Close register"
        @click="modal?.close()"
      >
        <UIcon name="i-lucide-x" />
      </button>
    </div>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-if="busy || notice" role="status">{{ busy ? 'Saving…' : notice }}</p>
    <p v-if="!live" role="alert">Waiting for live connection.</p>
    <div v-if="registerError" role="alert">
      Register unavailable. Check your connection and try again.<button
        @click="load"
      >
        Retry
      </button>
    </div>
    <p v-else-if="!state">Loading register…</p>
    <fieldset v-if="state" :disabled="busy || !live">
      <template v-if="sale">
        <SaleReceipt :sale="sale" />
        <button class="primary" @click="print">
          <UIcon name="i-lucide-printer" /> Print receipt
        </button>
        <button @click="open()">Back to register</button>
        <details
          v-if="
            manage &&
            !sale.refundedAt &&
            sale.total &&
            sale.payments.every((p) => p.source === 'MANUAL')
          "
        >
          <summary>Record full refund</summary>
          <form
            v-if="state.shift && !state.shift.closedAt"
            @submit.prevent="
              command({
                action: 'refund',
                receiptId: sale.id,
                shiftId: state.shift.id,
                reason,
              })
            "
          >
            <p>
              Return funds using the original methods first. This records the
              full refund in your current shift and restores any stock deducted
              at sale. Adjust damaged or discarded units separately.
            </p>
            <label
              >Refund reason<input
                v-model.trim="reason"
                maxlength="160"
                required
            /></label>
            <button :disabled="!reason">Confirm full refund</button>
          </form>
          <p v-else>Open your shift before recording a refund.</p>
        </details>
      </template>
      <template v-else-if="sessionId">
        <SessionBill
          v-if="table?.play"
          :key="table.id + ':' + table.version"
          :table="table"
          :play="table.play"
          :state="state"
          :fee="display(table).fee"
          :manage="manage"
          :staff="staff"
          @command="command"
          @register="open()"
        />
        <p v-else>
          This session has left the floor. Check recent receipts for its
          settlement.
        </p>
        <button v-if="!staff" @click="open()">Register & receipts</button>
      </template>
      <template v-else-if="!staff">
        <ShiftPanel
          :key="(state.shift?.id ?? '') + (state.shift?.closedAt ?? '')"
          :shift="state.shift"
          @command="command"
        />
        <details v-if="access.membership?.permissions.includes('PRODUCTS')">
          <summary>Add menu item</summary>
          <form
            @submit.prevent="
              command({
                action: 'menu',
                name,
                price: centavos(price),
                purchaseCost:
                  purchaseCost === '' ? null : centavos(purchaseCost),
                openingStock,
              })
            "
          >
            <label
              >Item name<input v-model.trim="name" maxlength="60" required
            /></label>
            <label
              >Unit price (PHP)<input
                v-model="price"
                type="number"
                min="0.01"
                max="1000000"
                step="0.01"
                required
            /></label>
            <label
              >Unit purchase cost (PHP)<input
                v-model="purchaseCost"
                type="number"
                min="0"
                max="1000000"
                step="0.01"
                placeholder="Optional"
            /></label>
            <label v-if="access.enabled('INVENTORY')"
              >Opening stock<input
                v-model.number="openingStock"
                required
                type="number"
                min="0"
                max="1000000"
            /></label>
            <button class="primary">Save item</button>
          </form>
        </details>
        <h3>Recent receipts</h3>
        <form @submit.prevent="showReceipt(lookup)">
          <label
            >Receipt number<input
              v-model.trim="lookup"
              maxlength="36"
              required /></label
          ><button>Find receipt</button>
        </form>
        <p v-if="!state.receipts.length">No receipts yet.</p>
        <button
          v-for="r in state.receipts"
          :key="r.id"
          class="receipt-link"
          @click="showReceipt(r.id)"
        >
          <span>{{ r.tableName }} · {{ localStamp(r.issuedAt) }}</span>
          <strong
            >{{ r.refundedAt ? 'Refunded ' : '' }}{{ php(r.total) }}</strong
          >
        </button>
      </template>
    </fieldset>
  </dialog>
  <Teleport to="body">
    <div v-if="sale" class="print-copy"><SaleReceipt :sale="sale" /></div>
  </Teleport>
</template>
