<script setup lang="ts">
import { useAccess } from '../stores/access'
const emit = defineEmits<{ settings: [] }>()
const access = useAccess()
const atLimit = computed(
  () =>
    access.branches.length >=
    (access.membership?.entitlements.branchLimit ?? Infinity),
)
const createDialog = ref<HTMLDialogElement>()
const name = ref('')
const reason = ref('')
const employee = ref('')
const purpose = ref('')
const search = ref('')
const directory = computed(() => {
  const counts = new Map<string, number>()
  for (const person of access.people) {
    for (const id of person.branchIds) counts.set(id, (counts.get(id) ?? 0) + 1)
  }
  return access.branches
    .filter((b) =>
      b.name.toLowerCase().includes(search.value.trim().toLowerCase()),
    )
    .map((b) => ({ ...b, count: counts.get(b.id) ?? 0 }))
})
const assigned = computed(() =>
  access.people.filter((p) => p.branchIds.includes(access.selected?.id ?? '')),
)
const available = computed(() =>
  access.people.filter((p) => !p.branchIds.includes(access.selected?.id ?? '')),
)
watch(
  () => access.selected?.id,
  () => {
    employee.value = purpose.value = ''
  },
)
async function create() {
  await access.create(name.value, reason.value)
  if (!access.error) {
    search.value = name.value = reason.value = ''
    createDialog.value?.close()
  }
}
function openCreate() {
  name.value = reason.value = ''
  createDialog.value?.showModal()
}
async function assign() {
  await access.assign(employee.value, purpose.value)
  if (!access.error) employee.value = purpose.value = ''
}
</script>
<template>
  <section class="branches" aria-labelledby="branch-title">
    <div class="floor-head">
      <h2 id="branch-title">Branches</h2>
      <div class="actions">
        <button @click="access.reload()">
          <UIcon name="i-lucide-refresh-cw" />Refresh branches
        </button>
        <button class="primary" :disabled="atLimit" @click="openCreate">
          <UIcon name="i-lucide-plus" />Create branch
        </button>
      </div>
    </div>
    <p v-if="atLimit">Branch limit reached for this plan.</p>
    <div class="cards">
      <div class="sheet">
        <div v-if="access.branches.length" class="directory">
          <label
            >Find a branch<input
              type="search"
              placeholder="Search branches"
              v-model="search"
          /></label>
          <div class="locations">
            <button
              v-for="branch in directory"
              :key="branch.id"
              :aria-pressed="branch.id === access.selected?.id"
              @click="access.select(branch.id)"
            >
              <UIcon name="i-lucide-store" />
              <span>{{ branch.name }}</span>
              <small>{{ branch.count }} staff</small>
              <UIcon
                v-if="branch.id === access.selected?.id"
                name="i-lucide-check"
              />
            </button>
            <p v-if="!directory.length">No branches match your search.</p>
          </div>
        </div>
        <p v-else-if="!access.busy && !access.error">
          Create your first branch to start assigning staff.
        </p>
      </div>
      <div v-if="access.selected" class="sheet">
        <div>
          <h3>
            <UIcon name="i-lucide-users" /> Staff at {{ access.selected.name }}
          </h3>
          <p v-if="!assigned.length">No staff assigned to this branch.</p>
          <ul v-else>
            <li v-for="person in assigned" :key="person.userId">
              <span>{{ person.email }}</span
              ><small>{{ person.role }}</small>
            </li>
          </ul>
        </div>
        <button @click="emit('settings')">
          <UIcon name="i-lucide-settings" />Branch settings
        </button>
        <DisplaySettings :key="access.selected.id" :branch="access.selected" />
        <form @submit.prevent="assign">
          <h3><UIcon name="i-lucide-user-plus" /> Grant branch access</h3>
          <template v-if="available.length">
            <label
              >Staff member<select v-model="employee" required>
                <option disabled value="">Choose staff</option>
                <option
                  v-for="p in available"
                  :key="p.userId"
                  :value="p.userId"
                >
                  {{ p.email }} · {{ p.role }}
                </option>
              </select></label
            >
            <label
              >Assignment reason<input
                v-model.trim="purpose"
                required
                maxlength="160"
            /></label>
            <button class="primary" :disabled="!employee || !purpose">
              Grant access
            </button>
          </template>
          <p v-else>
            {{
              access.people.length
                ? 'All staff have access.'
                : 'No staff members yet.'
            }}
          </p>
        </form>
      </div>
    </div>
    <dialog
      ref="createDialog"
      aria-labelledby="create-branch-title"
      @cancel="access.busy && $event.preventDefault()"
    >
      <form @submit.prevent="create">
        <div class="floor-head">
          <h3 id="create-branch-title">Create a branch</h3>
          <button
            type="button"
            aria-label="Close create branch"
            :disabled="access.busy"
            @click="createDialog?.close()"
          >
            <UIcon name="i-lucide-x" />
          </button>
        </div>
        <p v-if="access.error" role="alert">{{ access.error }}</p>
        <label
          >Branch name<input v-model.trim="name" required maxlength="80"
        /></label>
        <label
          >Creation reason<input v-model.trim="reason" required maxlength="160"
        /></label>
        <button class="primary" :disabled="access.busy || !name || !reason">
          Create branch
        </button>
      </form>
    </dialog>
  </section>
</template>
<style scoped>
.branches,
.sheet,
.directory,
.locations {
  display: grid;
  gap: var(--gap);
  min-width: 0;
}
.sheet {
  background: var(--surface);
  padding: var(--pad);
  border: 1px solid var(--edge);
  border-radius: var(--radius);
  box-shadow: var(--shadow);
  overflow-wrap: anywhere;
}
.locations {
  gap: 0.5rem;
  grid-auto-rows: max-content;
  max-height: 20rem;
  overflow: auto;
  padding: 0.3rem;
  margin: -0.3rem;
}
.locations button,
li {
  display: flex;
  gap: 0.7rem;
  align-items: center;
  text-align: left;
}
.locations button {
  justify-content: flex-start;
  overflow-wrap: anywhere;
  min-width: 0;
}
.locations button[aria-pressed='true'] {
  background: var(--tint);
  color: var(--accent);
  border-color: var(--accent);
}
span:not(.iconify) {
  flex: 1;
  min-width: 0;
}
small {
  flex-shrink: 0;
  font-weight: 600;
  color: var(--muted);
}
li {
  padding: 0.9rem 0;
  border-bottom: 1px solid var(--edge);
  flex-wrap: wrap;
}
li:last-child {
  border: 0;
  padding-bottom: 0;
}
li small {
  color: var(--accent);
  background: var(--tint);
  padding: 0.25rem 0.55rem;
  border-radius: 0.5rem;
}
h3 .iconify {
  color: var(--accent);
  vertical-align: middle;
  margin-right: 0.3rem;
}
h3 {
  font-size: 1.15rem;
  font-weight: 700;
  letter-spacing: -0.02em;
}
form {
  padding: 0;
  gap: var(--tile-gap);
}
dialog {
  width: min(92vw, 30rem);
  max-height: 90dvh;
  margin: auto;
  padding: var(--pad);
  border: 1px solid var(--edge);
  border-radius: var(--radius);
  background: var(--surface);
  color: var(--ink);
  box-shadow: var(--shadow);
}
dialog::backdrop {
  background: #061e238c;
  backdrop-filter: blur(5px);
}
dialog form {
  display: grid;
}
.sheet > div + form {
  padding-top: var(--gap);
  border-top: 1px solid var(--edge);
}
@media (min-width: 720px) {
  .cards {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
