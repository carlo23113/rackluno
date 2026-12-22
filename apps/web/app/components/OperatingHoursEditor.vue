<script setup lang="ts">
import {
  type OperatingHours,
  allDayHours,
  weekdays,
  hoursLabel,
} from '@rackluno/shared'
const hours = defineModel<OperatingHours | null>()
const props = defineProps<{
  branch: boolean
  defaults?: OperatingHours | null
}>()
function changeScope(event: Event) {
  const custom = (event.target as HTMLSelectElement).value === 'custom'
  hours.value = custom
    ? (props.defaults ?? allDayHours()).map((day) => ({ ...day }))
    : null
}
function setDay(i: number, event: Event) {
  const mode = (event.target as HTMLSelectElement).value
  if (!hours.value) return
  hours.value[i] =
    mode === 'closed'
      ? { mode: 'closed' }
      : mode === 'allDay'
        ? { mode: 'allDay' }
        : { mode: 'custom', opens: '09:00', closes: '22:00' }
}
function copyMonday() {
  const first = hours.value?.[0]
  if (first) hours.value = weekdays.map(() => ({ ...first }))
}
</script>
<template>
  <p>
    Manila time. A closing time earlier than opening continues into the next
    day, even if that day is marked closed.
  </p>
  <label
    >Schedule
    <select :value="hours ? 'custom' : 'default'" @change="changeScope">
      <option value="default">
        {{ branch ? 'Use business hours' : 'Open 24 hours daily' }}
      </option>
      <option value="custom">Custom weekly hours</option>
    </select>
  </label>
  <template v-if="hours">
    <div class="day" v-for="(day, i) in hours" :key="i">
      <label
        >{{ weekdays[i] }}
        <select :value="day.mode" @change="setDay(i, $event)">
          <option value="allDay">24 hours</option>
          <option value="custom">Set times</option>
          <option value="closed">Closed</option>
        </select>
      </label>
      <template v-if="day.mode === 'custom'">
        <label
          >Opens<input
            :aria-label="weekdays[i] + ' opens'"
            type="time"
            required
            v-model="day.opens"
        /></label>
        <label
          >{{ day.closes < day.opens ? 'Closes next day' : 'Closes'
          }}<input
            :aria-label="weekdays[i] + ' closes'"
            type="time"
            required
            v-model="day.closes"
        /></label>
        <p v-if="day.opens === day.closes" role="alert">
          Choose different times or select 24 hours.
        </p>
      </template>
      <button v-if="i === 0" type="button" @click="copyMonday">
        Copy Monday to all days
      </button>
    </div>
  </template>
  <p v-else-if="branch">
    {{ defaults ? hoursLabel(defaults) : 'Open 24 hours daily' }}
  </p>
  <p>
    Existing reservations and games are kept. Closing does not automatically
    stop play or billing.
  </p>
</template>
<style scoped>
.day {
  display: grid;
  grid-template-columns: minmax(0, 1.3fr) repeat(2, minmax(0, 1fr));
  gap: var(--tile-gap);
  align-items: end;
  border-top: 1px solid var(--edge);
  padding-top: 0.8rem;
}
.day button,
.day p {
  grid-column: 1/-1;
  justify-self: start;
}
.day input,
.day select {
  width: 100%;
  min-width: 0;
}
p:not([role]) {
  color: var(--muted);
}
@media (max-width: 640px) {
  .day {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .day label:first-child {
    grid-column: 1/-1;
  }
}
</style>
