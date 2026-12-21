<script setup lang="ts">
import { quote, startPricing } from '@rackluno/billing'
import {
  pricingRules,
  type PricingRules,
  type FloorTable,
} from '@rackluno/shared'
const packageName = defineModel<string>('packageName', { default: '' })
const minutes = defineModel<number>({ required: true })
const props = defineProps<{
  rules?: PricingRules
  from: number
  hourly: number
  discount?: number
  next?: string
  extension?: boolean
  play?: FloorTable['play']
  clock?: number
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
  if (packageName.value) return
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
const rules = computed(() => props.rules ?? pricingRules.parse({}))
watch(packageName, (name) => {
  const pack = rules.value.packages.find((p) => p.name === name)
  if (pack) minutes.value = pack.minutes
  else minutes.value = preset.value === -1 ? custom.value : preset.value
})
const estimate = computed(() => {
  if (!valid.value) return 0
  if (props.extension && props.play) {
    const play = props.play
    const end = new Date(props.from + minutes.value * 60000)
    return quote(
      {
        ...play,
        startedAt: new Date(play.startedAt),
        stoppedAt: end,
        plannedEnd: end,
        pauses: play.pauses.map((p) => ({
          startedAt: new Date(p.startedAt),
          endedAt: new Date(p.endedAt ?? props.clock ?? props.from),
        })),
      },
      end,
    ).fee
  }
  const start = new Date(props.from)
  const selected = startPricing(
    rules.value,
    props.hourly,
    start,
    minutes.value,
    packageName.value || undefined,
  )
  return quote(
    {
      ...selected,
      startedAt: start,
      stoppedAt: null,
      pauses: [],
      discountPercent: props.discount,
    },
    new Date(props.from + minutes.value * 60000),
  ).fee
})
</script>
<template>
  <div class="duration">
    <label v-if="!extension && rules.packages.length"
      >Pricing
      <select v-model="packageName">
        <option value="">Metered play</option>
        <option
          v-for="pack in rules.packages"
          :key="pack.name"
          :value="pack.name"
        >
          {{ pack.name }} · {{ pack.minutes }} min · {{ php(pack.price) }}
        </option>
      </select>
    </label>
    <label v-if="!packageName"
      >{{ extension ? 'Add time' : 'Session duration' }}
      <select v-model.number="preset">
        <option v-if="!extension" :value="0">Open time</option>
        <option :value="30">30 minutes</option>
        <option :value="60">1 hour</option>
        <option :value="120">2 hours</option>
        <option :value="-1">Custom duration</option>
      </select>
    </label>
    <label v-if="!packageName && preset === -1"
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
        {{
          rules.overtime && !extension
            ? 'Included until in Manila'
            : 'Ends in Manila'
        }}
        <strong>{{ playTime(from + minutes * 60000) }}</strong>
      </div>
      <div>
        Estimated play fee <strong>{{ php(estimate) }}</strong>
      </div>
      <p v-if="packageName">
        The full package price applies if stopped early. Pauses keep the
        deadline fixed.
      </p>
      <p v-else-if="!extension">
        Pauses reduce metered time. The deadline stays fixed.
      </p>
      <p v-else>
        Estimated total assumes play resumes now and continues to the new
        deadline.
      </p>
    </div>
    <p v-else-if="minutes === 0 && !extension">
      Billed until stopped at
      {{ php(startPricing(rules, hourly, new Date(from)).hourly) }}/hr{{
        discount ? ' less ' + discount + '%' : ''
      }}. Blocks new bookings until you stop or set an end.
    </p>
    <p v-else role="alert">Enter 1–1,440 whole minutes.</p>
    <p v-if="!extension && rules.overtime">
      Timed play continues into overtime until stopped. A future reservation
      prevents starting overtime-enabled play.
    </p>
    <p v-if="!extension">
      Minimum {{ php(rules.minimum) }} before discount ·
      {{ rules.graceMinutes }} min grace ·
      {{ rules.rounding.toLowerCase() }} billing increments. Happy hour rates
      are selected at start.
    </p>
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
