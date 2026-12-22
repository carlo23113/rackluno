<script setup lang="ts">
import {
  floorCommand,
  tableHistory,
  type Branch,
  type FloorCommand,
  type FloorTable,
  type ArchivedTable,
  type TableCategory,
} from '@rackluno/shared'
import { useAccess } from '../stores/access'
import FloorPlan from './FloorPlan.vue'
const props = defineProps<{ branch: Branch }>()
const access = useAccess()
const {
  tables,
  archived,
  categories,
  now,
  live,
  error,
  loaded,
  tableLimitReached,
  limitMessage,
  retry,
  saving,
  execute,
} = useFloor(props.branch)
const tabs = ['Tables', 'Floor plan', 'Categories', 'Archived'] as const
const tab = ref<(typeof tabs)[number]>('Tables')
const search = ref('')
const notice = ref(''),
  problem = ref('')
const plan = ref<InstanceType<typeof FloorPlan>>()
const dialog = ref<HTMLDialogElement>()
const mode = ref<
  | 'Add table'
  | 'Edit table'
  | 'Archive table'
  | 'Restore table'
  | 'Add category'
  | 'Edit category'
  | 'Remove category'
  | 'Session history'
>('Add table')
const selected = ref<FloorTable | ArchivedTable>()
const preset = ref<TableCategory>()
const name = ref(''),
  category = ref(''),
  room = ref(''),
  price = ref(''),
  reason = ref('')
const blocked = computed(
  () =>
    tableLimitReached.value &&
    (mode.value === 'Add table' || mode.value === 'Restore table'),
)
const editingTable = computed(
  () => mode.value === 'Edit table' || mode.value === 'Add table',
)
const rooms = computed(() =>
  Array.from(new Set(['Main hall', ...tables.value.map((t) => t.room)])),
)
const rows = computed(() =>
  (tab.value === 'Archived' ? archived.value : tables.value).filter((t) =>
    [t.name, t.category, t.room].some((v) =>
      v.toLowerCase().includes(search.value.trim().toLowerCase()),
    ),
  ),
)
const history = ref<ReturnType<typeof tableHistory.parse>>()
const loading = ref(false)
const page = ref(1)
function switchTab(label: typeof tab.value) {
  tab.value = label
  search.value = notice.value = problem.value = ''
}
function locked(t: ArchivedTable) {
  const row = tables.value.find((row) => row.id === t.id)
  return !!(row?.play || row?.reservation)
}
let sequence = 0
function closed() {
  problem.value = ''
  sequence++
}
async function loadHistory(n: number) {
  const id = selected.value?.id
  if (!id) return
  const seq = ++sequence
  loading.value = true
  problem.value = ''
  try {
    const result = tableHistory.parse(
      await access.floorRequest(
        '/businesses/' +
          props.branch.businessId +
          '/branches/' +
          props.branch.id +
          '/floor/' +
          id +
          '/history?page=' +
          n,
      ),
    )
    if (seq === sequence) {
      history.value = result
      page.value = n
    }
  } catch {
    if (seq === sequence) problem.value = 'Could not load sessions. Try again.'
  } finally {
    if (seq === sequence) loading.value = false
  }
}
function defaultRate() {
  const c = categories.value.find((c) => c.name === category.value)
  if (c) price.value = (c.hourly / 100).toFixed(2)
}
function open(
  next: typeof mode.value,
  t?: FloorTable | ArchivedTable,
  c?: TableCategory,
) {
  mode.value = next
  selected.value = t
  preset.value = c
  name.value = t?.name ?? c?.name ?? ''
  category.value = t?.category ?? categories.value[0]?.name ?? 'Standard'
  room.value = t?.room ?? 'Main hall'
  price.value = ((t?.hourly ?? c?.hourly ?? 20000) / 100).toFixed(2)
  if (next === 'Add table') defaultRate()
  notice.value = problem.value = reason.value = ''
  history.value = undefined
  if (next === 'Session history') void loadHistory(1)
  dialog.value?.showModal()
}
async function send(command: FloorCommand) {
  problem.value = notice.value = ''
  if (!floorCommand.safeParse(command).success) {
    problem.value = 'Check the required fields, price and coordinates.'
    return
  }
  try {
    if (await execute(command)) {
      dialog.value?.close()
      plan.value?.reset()
      search.value = ''
      notice.value =
        command.action === 'position' ? 'Position saved.' : 'Changes saved.'
    }
  } catch {
    problem.value =
      command.action === 'position'
        ? 'Position unavailable or table changed. Cancel and select the table again.'
        : 'Could not save. Check for a duplicate name, a booking or a recent change, then reopen the form.'
  }
}
function place(
  t: FloorTable,
  posX: number,
  posY: number,
  rotation: number,
  why: string,
) {
  void send({
    action: 'position',
    version: t.version,
    tableId: t.id,
    posX,
    posY,
    rotation,
    reason: why,
  })
}
function save() {
  const t = selected.value,
    c = preset.value
  const details = {
    name: name.value,
    hourly: centavos(price.value),
    reason: reason.value,
  }
  const table = { ...details, room: room.value, category: category.value }
  if (mode.value === 'Add table') return send({ action: 'add', ...table })
  if (mode.value === 'Remove category' && c)
    return send({
      action: 'removeCategory',
      id: c.id,
      version: c.version,
      reason: reason.value,
    })
  if (!t)
    return send({
      action: 'category',
      ...details,
      existing: c ? { id: c.id, version: c.version } : undefined,
    })
  const target = { tableId: t.id, version: t.version }
  if (mode.value === 'Edit table')
    return send({ action: 'edit', ...table, ...target })
  return send({
    action: 'archive',
    ...target,
    reason: reason.value,
    archived: mode.value === 'Archive table',
  })
}
function inUse(c: TableCategory) {
  return [...tables.value, ...archived.value].some((t) => t.category === c.name)
}
</script>
<template>
  <section class="manage">
    <div class="floor-head">
      <h2>Manage tables</h2>
      <div class="commands">
        <button @click="$router.push({ path: '/', force: true })">
          Back to floor
        </button>
        <button
          v-if="tab === 'Categories'"
          class="primary"
          :disabled="!live"
          @click="open('Add category')"
        >
          Add category
        </button>
        <button
          v-else
          class="primary"
          :disabled="!live || tableLimitReached"
          :aria-describedby="tableLimitReached ? 'table-limit' : undefined"
          @click="open('Add table')"
        >
          Add table
        </button>
      </div>
    </div>
    <div class="commands" role="group" aria-label="Manage tables">
      <button
        v-for="label in tabs"
        :key="label"
        :aria-pressed="tab === label"
        @click="switchTab(label)"
      >
        {{ label }}
      </button>
    </div>
    <p
      v-if="tableLimitReached && tab !== 'Categories'"
      id="table-limit"
      class="limit-note"
      role="status"
    >
      <UIcon name="i-lucide-info" />{{ limitMessage }}
    </p>
    <p v-if="!live" role="status">
      {{ error || (loaded ? 'Reconnecting…' : 'Connecting…') }}
      <button @click="retry">Reconnect</button>
    </p>
    <p v-if="notice" role="status">{{ notice }}</p>
    <p v-if="problem && !dialog?.open" role="alert">{{ problem }}</p>
    <fieldset v-if="loaded" :disabled="saving || !live" class="sheet">
      <template v-if="tab === 'Floor plan'">
        <FloorPlan
          v-if="tables.length"
          ref="plan"
          edit
          :tables="tables"
          :now="now"
          :live="live && !saving"
          @place="place"
        />
        <p v-else>Add a table to arrange the floor.</p>
      </template>
      <template v-else-if="tab === 'Categories'">
        <p>
          Default rates fill in when adding a table or changing its category.
          Existing rates stay in place. Only unused categories can be removed.
        </p>
        <p v-if="!categories.length">
          No categories yet. Add one to set a default hourly rate.
        </p>
        <article v-for="c in categories" :key="c.id">
          <div>
            <strong>{{ c.name }}</strong>
            <p>{{ php(c.hourly) }} / hr</p>
          </div>
          <div class="commands">
            <button @click="open('Edit category', undefined, c)">
              Edit category
            </button>
            <button
              :disabled="inUse(c)"
              @click="open('Remove category', undefined, c)"
            >
              Remove
            </button>
          </div>
        </article>
      </template>
      <template v-else>
        <label
          >Find a table<input
            v-model="search"
            type="search"
            placeholder="Name, category or room"
        /></label>
        <p v-if="!rows.length">
          {{
            search
              ? 'No matching tables.'
              : tab === 'Archived'
                ? 'No archived tables.'
                : 'No tables yet.'
          }}
        </p>
        <article v-for="t in rows" :key="t.id">
          <div>
            <strong>{{ t.name }}</strong>
            <p>{{ t.room }} · {{ t.category }} · {{ php(t.hourly) }} / hr</p>
          </div>
          <div class="commands">
            <button @click="open('Session history', t)">History</button>
            <template v-if="tab === 'Tables'">
              <button @click="open('Edit table', t)">Edit table</button>
              <button :disabled="locked(t)" @click="open('Archive table', t)">
                Archive
              </button>
            </template>
            <button
              v-else
              :disabled="tableLimitReached"
              :aria-describedby="tableLimitReached ? 'table-limit' : undefined"
              @click="open('Restore table', t)"
            >
              Restore
            </button>
          </div>
          <p v-if="locked(t)">
            Archive after settlement and any scheduled reservations.
          </p>
        </article>
      </template>
    </fieldset>
    <dialog
      ref="dialog"
      aria-labelledby="manage-title"
      @cancel="saving && $event.preventDefault()"
      @close="closed"
    >
      <div class="floor-head">
        <h3 id="manage-title">{{ mode }}</h3>
        <button :disabled="saving" aria-label="Close" @click="dialog?.close()">
          <UIcon name="i-lucide-x" />
        </button>
      </div>
      <p v-if="problem" role="alert">{{ problem }}</p>
      <template v-if="mode === 'Session history'">
        <strong>{{ selected?.name }}</strong>
        <p>
          Times at this table in Manila. Fees and active minutes cover the full
          session across all tables.
        </p>
        <p v-if="loading" role="status">Loading sessions…</p>
        <button v-else-if="problem" @click="loadHistory(page)">Retry</button>
        <template v-else-if="history">
          <p v-if="!history.sessions.length">No sessions yet.</p>
          <article v-for="s in history.sessions" :key="s.id">
            <div>
              <strong>{{ s.status }} · {{ php(s.fee) }}</strong>
              <p v-for="(visit, i) in s.visits" :key="i">
                {{ localStamp(visit.enteredAt) }} –
                {{ visit.leftAt ? localStamp(visit.leftAt) : 'Now' }}
                {{ visit.transferred ? '· Transferred' : '' }}
              </p>
              <p>
                {{ (s.activeMs / 60000).toFixed(1) }} min ·
                {{ php(s.hourly) }} / hr
              </p>
            </div>
          </article>
          <div class="floor-head" v-if="page > 1 || history.more">
            <button :disabled="page === 1" @click="loadHistory(page - 1)">
              Previous</button
            >Page {{ page
            }}<button :disabled="!history.more" @click="loadHistory(page + 1)">
              Next
            </button>
          </div>
        </template>
      </template>
      <form v-else @submit.prevent="save">
        <fieldset :disabled="saving || !live">
          <template
            v-if="
              editingTable ||
              mode === 'Add category' ||
              mode === 'Edit category'
            "
          >
            <label
              >{{ editingTable ? 'Table name' : 'Category name'
              }}<input
                v-model.trim="name"
                required
                :maxlength="editingTable ? 60 : 40"
            /></label>
            <template v-if="editingTable">
              <label
                >Category<select v-model="category" @change="defaultRate">
                  <option
                    v-if="!categories.some((c) => c.name === category)"
                    :value="category"
                  >
                    {{ category }}
                  </option>
                  <option v-for="c in categories" :key="c.id" :value="c.name">
                    {{ c.name }}
                  </option>
                </select></label
              >
              <label
                >Room or floor<input
                  v-model.trim="room"
                  list="rooms"
                  required
                  maxlength="60"
              /></label>
              <datalist id="rooms">
                <option v-for="r in rooms" :key="r" :value="r" />
              </datalist>
              <p>
                Enter a new room name to create it. Moving a table resets its
                position.
              </p>
            </template>
            <label
              >{{
                editingTable ? 'Hourly rate' : 'Default hourly rate'
              }}
              (PHP)<input
                type="number"
                min="0.01"
                max="1000000"
                step="0.01"
                required
                v-model="price"
            /></label>
            <p v-if="selected">Rate changes apply to future sessions.</p>
          </template>
          <p v-else>{{ mode }} · {{ name }}</p>
          <label
            >Reason<input v-model.trim="reason" required maxlength="160"
          /></label>
          <p v-if="blocked" role="status">{{ limitMessage }}</p>
          <button class="primary" :disabled="!reason || blocked">
            {{ saving ? 'Saving…' : 'Save changes' }}
          </button>
        </fieldset>
      </form>
    </dialog>
  </section>
</template>
<style scoped>
.manage {
  display: grid;
  min-width: 0;
  gap: var(--gap);
  overflow-wrap: anywhere;
}
.commands,
article {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  flex-wrap: wrap;
}
button[aria-pressed='true'] {
  background: var(--tint);
  color: var(--accent);
  border-color: var(--accent);
}
.sheet,
dialog {
  min-width: 0;
  background: var(--surface);
  padding: var(--pad);
  border: 1px solid var(--edge);
  border-radius: var(--radius);
  box-shadow: var(--shadow);
}
article {
  justify-content: space-between;
  border-top: 1px solid var(--edge);
  padding-top: var(--tile-gap);
}
article > p {
  width: 100%;
}
dialog {
  margin: auto;
  width: min(92vw, 32rem);
  max-height: 90dvh;
  color: var(--ink);
}
dialog::backdrop {
  background: #061e238c;
  backdrop-filter: blur(5px);
}
dialog > * + * {
  margin-top: 1rem;
}
form {
  padding: 0;
}
h3 {
  font-weight: 700;
  font-size: 1.2rem;
}
</style>
