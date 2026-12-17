<script setup lang="ts">
import { feeAt, memberFee } from '@rackluno/billing'
const minutes = defineModel<number>({ required: true })
const props = defineProps<{
  from: number
  hourly: number
  discount?: number
  next?: string
  extension?: boolean
  activeMs?: number
}>()
const standard = [0, 30, 60, 120]
const preset = ref(standard.includes(minutes.value) ? minutes.value : -1)
const custom = ref(
  preset.value === -1 && validDuration(minutes.value) ? minutes.value : 45,
)
watch(minutes, (value) => {
  if (value === 0) preset.value = 0
})
watch([preset, custom], () => {
  minutes.value =
    preset.value !== -1
      ? preset.value
      : validDuration(custom.value)
        ? custom.value
        : -1
})
const valid = computed(() => validDuration(minutes.value))
const conflict = computed(() =>
  conflictsWithBooking(props.from, minutes.value, props.next),
)
const estimate = computed(() =>
  memberFee(
    feeAt(
      props.hourly,
      Math.floor(props.activeMs ?? 0) + minutes.value * 60000,
    ),
    props.discount,
  ),
)
</script>
<template>
  <div class="duration">
    <label
      >{{ extension ? 'Add time' : 'Session duration' }}
      <select v-model.number="preset">
        <option v-if="!extension" :value="0">Open time</option>
        <option :value="30">30 minutes</option>
        <option :value="60">1 hour</option>
        <option :value="120">2 hours</option>
        <option :value="-1">Custom duration</option>
      </select>
    </label>
    <label v-if="preset === -1"
      >Minutes<input
        v-model.number="custom"
        type="number"
        min="1"
        max="1440"
        step="1"
        inputmode="numeric"
    /></label>
    <div v-if="valid" class="preview">
      <div>
        Ends in Manila <strong>{{ playTime(from + minutes * 60000) }}</strong>
      </div>
      <div>
        Estimated play fee <strong>{{ php(estimate) }}</strong>
      </div>
      <p>Pausing reduces the fee. The end time stays fixed.</p>
    </div>
    <p v-else-if="minutes === 0 && !extension">
      Billed until stopped at {{ php(hourly) }}/hr{{
        discount ? ' less ' + discount + '%' : ''
      }}. Blocks new bookings until you stop or set an end.
    </p>
    <p v-else role="alert">Enter 1–1,440 whole minutes.</p>
    <p v-if="conflict" role="alert">
      Reserved from {{ localStamp(next!) }}. Choose a duration that ends before
      or at that time.
    </p>
  </div>
</template>
<style scoped>
.duration,
.preview {
  display: grid;
  gap: 0.65rem;
  min-width: 0;
}
.duration p {
  font-size: 0.86rem;
}
.preview {
  padding: 1rem;
  border-radius: 0.8rem;
  background: var(--tint);
}
.preview div {
  display: flex;
  justify-content: space-between;
  gap: 0.5rem;
  flex-wrap: wrap;
  font-size: 0.87rem;
}
.preview strong {
  color: var(--accent);
}
</style>
