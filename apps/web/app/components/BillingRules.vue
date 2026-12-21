<script setup lang="ts">
import {
  pricingRules,
  type BusinessPricing,
  type SaveBusinessPricing,
} from '@rackluno/shared'
const props = defineProps<{
  settings: BusinessPricing
  live: boolean
  saving: boolean
  error: string
}>()
const emit = defineEmits<{ close: []; save: [command: SaveBusinessPricing] }>()
const dialog = ref<HTMLDialogElement>()
const rules = ref(
  pricingRules.parse(structuredClone(toRaw(props.settings.pricing))),
)
const reason = ref('')
const invalid = ref('')
const days = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
]
const money = (event: Event) =>
  centavos((event.target as HTMLInputElement).value)
const clock = (minute: number) =>
  String(Math.floor(minute / 60)).padStart(2, '0') +
  ':' +
  String(minute % 60).padStart(2, '0')
function minute(event: Event) {
  const [h, m] = (event.target as HTMLInputElement).value.split(':').map(Number)
  return h! * 60 + m!
}
function happy(enabled: boolean) {
  rules.value.happyHour = enabled
    ? {
        days: [1, 2, 3, 4, 5],
        startMinute: 840,
        endMinute: 1020,
        hourly: 20000,
      }
    : null
}
function save() {
  const parsed = pricingRules.safeParse(rules.value)
  if (!parsed.success) {
    invalid.value = parsed.error.issues[0]?.message ?? 'Check billing rules'
    return
  }
  invalid.value = ''
  emit('save', {
    version: props.settings.version,
    pricing: parsed.data,
    reason: reason.value,
  })
}
onMounted(() => dialog.value?.showModal())
</script>
<template>
  <dialog
    ref="dialog"
    aria-labelledby="billing-title"
    @close="emit('close')"
    @cancel="saving && $event.preventDefault()"
  >
    <div class="floor-head">
      <h3 id="billing-title">Business billing rules</h3>
      <button
        type="button"
        aria-label="Close billing rules"
        :disabled="saving"
        @click="emit('close')"
      >
        Close
      </button>
    </div>
    <p>
      Applies to new sessions across all branches and tables. All amounts are
      PHP.
    </p>
    <p v-if="error || invalid" role="alert">{{ error || invalid }}</p>
    <form @submit.prevent="save">
      <fieldset :disabled="saving || !live">
        <label
          >Billing increment<select v-model="rules.rounding">
            <option value="SECOND">Prorate hourly rate by second</option>
            <option value="MINUTE">Round up to each minute</option>
            <option value="HOUR">Round up to each hour</option>
          </select></label
        >
        <label
          >Minimum charge (PHP)<input
            type="number"
            min="0"
            max="1000000"
            step="0.01"
            required
            :value="rules.minimum / 100"
            @input="rules.minimum = money($event)"
        /></label>
        <label
          >Grace period (minutes)<input
            type="number"
            min="0"
            max="60"
            v-model.number="rules.graceMinutes"
            required
        /></label>
        <p>
          Metered play receives these free active minutes at the start. Timed
          sessions also receive this grace after their deadline before overtime
          is charged. Packages receive grace after their deadline.
        </p>
        <label class="check"
          ><input type="checkbox" v-model="rules.overtime" /> Continue timed
          play into overtime</label
        >
        <label
          >Overtime hourly rate (PHP)<input
            type="number"
            min="0"
            max="1000000"
            step="0.01"
            required
            :value="rules.overtimeHourly / 100"
            @input="rules.overtimeHourly = money($event)"
        /></label>
        <p>
          Use 0 to retain the session rate. Overtime continues until staff stop
          play and requires a table without future reservations.
        </p>
        <h4>Fixed-price packages</h4>
        <div
          v-for="(pack, index) in rules.packages"
          :key="index"
          class="package"
        >
          <label
            >Package name<input
              v-model.trim="pack.name"
              maxlength="60"
              required
          /></label>
          <label
            >Package minutes<input
              type="number"
              min="1"
              max="1440"
              required
              v-model.number="pack.minutes"
          /></label>
          <label
            >Package price (PHP)<input
              type="number"
              min="0"
              max="1000000"
              step="0.01"
              required
              :value="pack.price / 100"
              @input="pack.price = money($event)"
          /></label>
          <button type="button" @click="rules.packages.splice(index, 1)">
            Remove package
          </button>
        </div>
        <button
          type="button"
          :disabled="rules.packages.length >= 20"
          @click="rules.packages.push({ name: '', minutes: 60, price: 20000 })"
        >
          Add package
        </button>
        <p>
          Packages charge their full price even when stopped early. Extra time
          after the package and grace uses the overtime rate.
        </p>
        <label class="check"
          ><input
            type="checkbox"
            :checked="!!rules.happyHour"
            @change="happy(($event.target as HTMLInputElement).checked)"
          />
          Enable happy hour</label
        >
        <template v-if="rules.happyHour">
          <div class="days">
            <label v-for="(day, index) in days" :key="day" class="check"
              ><input
                type="checkbox"
                :value="index"
                v-model="rules.happyHour.days"
              />{{ day }}</label
            >
          </div>
          <label
            >Happy hour starts (Manila)<input
              type="time"
              required
              :value="clock(rules.happyHour.startMinute)"
              @input="rules.happyHour.startMinute = minute($event)"
          /></label>
          <label
            >Happy hour ends (Manila)<input
              type="time"
              required
              :value="clock(rules.happyHour.endMinute)"
              @input="rules.happyHour.endMinute = minute($event)"
          /></label>
          <label
            >Happy hour rate (PHP/hour)<input
              type="number"
              min="0.01"
              max="1000000"
              step="0.01"
              required
              :value="rules.happyHour.hourly / 100"
              @input="rules.happyHour.hourly = money($event)"
          /></label>
          <p>
            The rate at session start applies throughout play. Package prices
            take precedence.
          </p>
        </template>
        <p>
          Minimum charges apply before the membership discount. Membership
          discounts cover all table charges.
        </p>
        <label
          >Reason<input v-model.trim="reason" maxlength="160" required
        /></label>
        <button class="primary" :disabled="!reason">
          {{ saving ? 'Saving…' : 'Save billing rules' }}
        </button>
      </fieldset>
    </form>
  </dialog>
</template>
<style scoped>
dialog {
  margin: auto;
  width: min(94vw, 38rem);
  max-height: 90dvh;
  background: var(--surface);
  color: var(--ink);
  border: 1px solid var(--edge);
  border-radius: var(--radius);
  padding: var(--pad);
}
dialog::backdrop {
  background: #061e238c;
}
dialog > *,
fieldset > * {
  margin-bottom: 1rem;
}
.check {
  display: flex;
  flex-direction: row;
  min-height: 44px;
  align-items: center;
  gap: 0.6rem;
}
.check input {
  width: auto;
}
.days {
  display: flex;
  flex-wrap: wrap;
  gap: 0.6rem;
}
.package {
  border: 1px solid var(--edge);
  padding: 1rem;
  border-radius: var(--radius);
  display: grid;
  gap: 0.6rem;
}
h3,
h4 {
  font-weight: 700;
}
p {
  font-size: 0.87rem;
}
</style>
