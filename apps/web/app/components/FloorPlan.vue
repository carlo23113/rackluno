<script setup lang="ts">
import type { FloorTable } from '@rackluno/shared'
const props = defineProps<{
  tables: FloorTable[]
  live: boolean
  closed?: boolean
  edit?: boolean
  staff?: boolean
  now: number
  visible?: FloorTable[]
}>()
const emit = defineEmits<{
  select: [table: FloorTable]
  place: [
    table: FloorTable,
    x: number,
    y: number,
    rotation: number,
    reason: string,
  ]
}>()
const rooms = computed(() =>
  Array.from(new Set(props.tables.map((t) => t.room))).sort(),
)
const room = ref('')
const selected = ref<FloorTable>()
const x = ref(0),
  y = ref(0),
  rotation = ref(0),
  reason = ref('')
let drag:
  | { id: number; left: number; top: number; x: number; y: number }
  | undefined
function reset() {
  selected.value = undefined
  drag = undefined
  reason.value = ''
}
defineExpose({ reset })
watch(
  rooms,
  (list) => {
    if (!list.includes(room.value)) room.value = list[0] ?? ''
  },
  { immediate: true },
)
watch(room, reset)
const visibleIds = computed(
  () => new Set((props.visible ?? props.tables).map((t) => t.id)),
)
const positions = computed(() => {
  const list = props.tables.filter((t) => t.room === room.value)
  const fixed = list.filter((t) => t.posX !== null)
  let slot = 0
  return list.map((t) => {
    if (t.posX !== null && t.posY !== null) return { t, x: t.posX, y: t.posY }
    let left: number, top: number
    do {
      left = (slot % 8) * 150 + 5
      top = Math.floor(slot / 8) * 150 + 5
      slot++
    } while (
      fixed.some(
        (f) => Math.abs(f.posX! - left) < 140 && Math.abs(f.posY! - top) < 140,
      )
    )
    return { t, x: left, y: top }
  })
})
const height = computed(() =>
  Math.max(
    600,
    ...positions.value.map((p) => p.y + 300),
    selected.value ? Number(y.value) + 150 : 0,
  ),
)
const conflict = computed(() =>
  positions.value.some(
    (p) =>
      p.t.id !== selected.value?.id &&
      p.t.posX !== null &&
      Math.abs(p.x - x.value) < 140 &&
      Math.abs(p.y - y.value) < 140,
  ),
)
const stale = computed(
  () =>
    selected.value &&
    positions.value.find((p) => p.t.id === selected.value?.id)?.t.version !==
      selected.value.version,
)
function choose(p: (typeof positions.value)[number]) {
  if (!props.edit) {
    emit('select', p.t)
    return
  }
  if (selected.value?.id === p.t.id) return
  selected.value = p.t
  x.value = p.x
  y.value = p.y
  rotation.value = p.t.rotation
}
function begin(event: PointerEvent, p: (typeof positions.value)[number]) {
  if (!props.edit || event.button !== 0 || !event.isPrimary || !props.live)
    return
  choose(p)
  const el = event.currentTarget as HTMLElement
  el.setPointerCapture(event.pointerId)
  drag = {
    id: event.pointerId,
    left: event.clientX,
    top: event.clientY,
    x: x.value,
    y: y.value,
  }
}
function endDrag() {
  drag = undefined
}
function move(event: PointerEvent) {
  if (!drag || drag.id !== event.pointerId) return
  x.value = Math.min(
    1060,
    Math.max(0, Math.round(drag.x + event.clientX - drag.left)),
  )
  y.value = Math.min(
    100000,
    Math.max(0, Math.round(drag.y + event.clientY - drag.top)),
  )
}
function status(t: FloorTable) {
  if (t.maintenance) return 'Maintenance'
  if (t.play) return t.play.status
  return t.reservation &&
    Date.parse(t.reservation.startsAt) <= props.now &&
    Date.parse(t.reservation.endsAt) > props.now
    ? 'Reserved'
    : props.closed
      ? 'Closed'
      : 'Available'
}
</script>
<template>
  <section class="plan" aria-label="Floor plan">
    <div class="floor-head">
      <label
        >Room or floor<select v-model="room">
          <option v-for="r in rooms" :key="r">{{ r }}</option>
        </select></label
      >
      <p v-if="edit">
        Drag a table or select it to enter coordinates. Save one table at a
        time.
      </p>
      <p v-else>Select a table to open its controls.</p>
    </div>
    <div class="scroll" tabindex="0" aria-label="Scrollable room">
      <div class="board" :style="{ height: height + 'px' }">
        <button
          v-for="p in positions"
          v-show="visibleIds.has(p.t.id)"
          :key="p.t.id"
          type="button"
          class="piece"
          :class="{ editing: edit, chosen: selected?.id === p.t.id }"
          :disabled="!live || (staff && !p.t.play)"
          :data-state="status(p.t)"
          :style="{
            left: (selected?.id === p.t.id ? x : p.x) + 'px',
            top: (selected?.id === p.t.id ? y : p.y) + 'px',
          }"
          :title="p.t.name + ' · ' + status(p.t)"
          @pointerdown="begin($event, p)"
          @pointermove="move"
          @lostpointercapture="endDrag"
          @click="choose(p)"
        >
          <TableArt
            :playing="!!p.t.play"
            :style="{
              transform:
                'rotate(' +
                (selected?.id === p.t.id ? rotation : p.t.rotation) +
                'deg)',
            }"
          />
          <strong>{{ p.t.name }}</strong
          ><small>{{ status(p.t) }}</small>
        </button>
      </div>
    </div>
    <form
      v-if="edit && selected"
      @submit.prevent="emit('place', selected, x, y, rotation, reason)"
    >
      <strong>{{ selected.name }}</strong>
      <label
        >Horizontal<input
          type="number"
          min="0"
          max="1060"
          v-model.number="x"
          required
      /></label>
      <label
        >Vertical<input
          type="number"
          min="0"
          max="100000"
          v-model.number="y"
          required
      /></label>
      <label
        >Rotation (°)<input
          type="number"
          min="0"
          max="359"
          v-model.number="rotation"
          required
      /></label>
      <button type="button" @click="rotation = (Number(rotation) + 90) % 360">
        Rotate 90°
      </button>
      <label
        >Layout reason<input v-model.trim="reason" maxlength="160" required
      /></label>
      <button class="primary" :disabled="!live || !reason || conflict || stale">
        Save position
      </button>
      <button type="button" @click="reset">Cancel</button>
      <p role="alert" v-if="stale">Table changed. Cancel and reselect it.</p>
      <p role="alert" v-else-if="conflict">
        Move clear of the other saved table.
      </p>
    </form>
  </section>
</template>
<style scoped>
.plan {
  min-width: 0;
  display: grid;
  gap: var(--tile-gap);
}
.scroll {
  overflow: auto;
  max-height: 65vh;
  border-radius: var(--radius);
  border: 1px solid var(--edge);
  background: var(--surface);
}
.board {
  position: relative;
  width: 1200px;
  background-image: radial-gradient(var(--edge) 1px, transparent 1px);
  background-size: 20px 20px;
}
.piece {
  position: absolute;
  width: 140px;
  height: 140px;
  padding: 4px;
  display: flex;
  flex-direction: column;
  gap: 0;
  border: 1px solid transparent;
  background: transparent;
  user-select: none;
}
.piece strong {
  width: 100%;
  white-space: nowrap;
  text-overflow: ellipsis;
  overflow: hidden;
}
.piece .table-art {
  width: 82px;
  height: 82px;
  flex: none;
  color: var(--accent);
  pointer-events: none;
}
.piece small {
  color: var(--accent);
}
.piece:is(
    [data-state='Reserved'],
    [data-state='Paused'],
    [data-state='Awaiting settlement']
  )
  small {
  color: var(--amber);
}
.piece[data-state='Playing'] small {
  color: var(--blue);
}
.piece[data-state='Maintenance'] {
  opacity: 0.65;
}
.editing {
  cursor: grab;
  touch-action: none;
}
.piece.chosen {
  border-color: var(--accent);
  background: var(--tint);
  z-index: 1;
}
form {
  display: flex;
  flex-flow: row wrap;
  align-items: end;
  gap: 0.65rem;
  background: var(--surface);
  border-radius: var(--radius);
}
form strong {
  width: 100%;
}
form label {
  flex: 1 1 7rem;
}
form label:last-of-type {
  flex-basis: 12rem;
}
</style>
