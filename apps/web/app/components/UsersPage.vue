<script setup lang="ts">
import {
  directoryUser,
  role,
  employeeRole,
  createEmployee,
  assignment,
  type DirectoryUser,
  type CreateEmployee,
} from '@rackluno/shared'
import CustomerDialog from './CustomerDialog.vue'
import { ApiError, useAccess } from '../stores/access'
const props = defineProps<{ businessId: string }>()
const access = useAccess()
const path = '/businesses/' + props.businessId
const users = ref<DirectoryUser[]>([])
const loading = ref(false)
const failed = ref(false)
const search = ref('')
const filter = ref('')
const notice = ref('')
const dialog = ref<HTMLDialogElement>()
const editing = ref<DirectoryUser>()
function savedAccess() {
  editing.value = undefined
  notice.value = 'Access saved. Ask the employee to refresh permissions.'
  void load()
}
const target = ref<DirectoryUser>()
const email = ref('')
const password = ref('')
const job = ref<CreateEmployee['role']>('STAFF')
const branchId = ref('')
const reason = ref('')
const saving = ref(false)
const error = ref('')
const labels = {
  OWNER: 'Owner',
  MANAGER: 'Manager',
  CASHIER: 'Cashier',
  STAFF: 'Staff',
  CUSTOMER: 'Customer',
}
const branches = computed(
  () => new Map(access.branches.map((b) => [b.id, b.name])),
)
const choices = computed(() =>
  access.branches.filter((b) => !target.value?.branchIds.includes(b.id)),
)
const tabs = ['All users', 'Staff', 'Customers'] as const
const tab = ref<(typeof tabs)[number]>('All users')
const customerDialog = ref<InstanceType<typeof CustomerDialog>>()
function switchTab(next: (typeof tabs)[number]) {
  tab.value = next
  filter.value = search.value = notice.value = ''
}
function customerSaved(email?: string) {
  if (email) switchTab('Customers')
  notice.value = email ? 'Customer account created.' : 'Membership updated.'
  void load()
}
const matches = computed(() =>
  users.value.filter(
    (u) =>
      (tab.value === 'All users' ||
        (tab.value === 'Customers'
          ? u.role === 'CUSTOMER'
          : employeeRole.safeParse(u.role).success)) &&
      (!filter.value || filter.value === u.role) &&
      u.email.toLowerCase().includes(search.value.trim().toLowerCase()),
  ),
)
function scope(user: DirectoryUser) {
  if (user.role === 'OWNER') return 'All branches'
  if (user.role === 'CUSTOMER')
    return !access.enabled('MEMBERSHIPS')
      ? 'Customer'
      : user.discountPercent + '% off table play'
  return (
    user.branchIds
      .map((id) => branches.value.get(id))
      .filter(Boolean)
      .join(', ') || 'No branches assigned'
  )
}
let generation = 0
async function load() {
  const current = ++generation
  loading.value = true
  failed.value = false
  try {
    const rows = directoryUser
      .array()
      .parse(await access.floorRequest(path + '/users'))
    if (current === generation) users.value = rows
  } catch {
    if (current === generation) {
      users.value = []
      failed.value = true
    }
  } finally {
    if (current === generation) loading.value = false
  }
}
watch(() => access.people, load, { immediate: true })
function open(user?: DirectoryUser) {
  target.value = user
  email.value = password.value = reason.value = error.value = notice.value = ''
  job.value = 'STAFF'
  branchId.value =
    choices.value.find((b) => b.id === access.selected?.id)?.id ??
    choices.value[0]?.id ??
    ''
  dialog.value?.showModal()
}
async function save() {
  if (saving.value) return
  const user = target.value
  const body = user
    ? assignment.safeParse({ userId: user.userId, reason: reason.value })
    : createEmployee.safeParse({
        email: email.value,
        password: password.value,
        role: job.value,
        branchId: branchId.value,
        reason: reason.value,
      })
  if (!body.success) {
    error.value = 'Check all fields and try again.'
    return
  }
  saving.value = true
  error.value = ''
  try {
    await access.floorRequest(
      user
        ? path + '/branches/' + branchId.value + '/assignments'
        : path + '/users',
      body.data,
    )
    dialog.value?.close()
    if (!user) search.value = filter.value = ''
    notice.value = user ? 'Branch access granted.' : 'Staff account created.'
    await access.reload()
  } catch (e) {
    error.value =
      e instanceof ApiError && e.status === 409
        ? 'That email is unavailable. Choose another address.'
        : 'Save unconfirmed. Refresh users before retrying.'
  } finally {
    saving.value = false
  }
}
</script>
<template>
  <section class="users" aria-labelledby="users-heading">
    <div class="floor-head">
      <h2 id="users-heading">Users</h2>
      <div class="commands">
        <button :disabled="loading" @click="access.reload()">
          <UIcon name="i-lucide-refresh-cw" />Refresh users
        </button>
        <button
          v-if="
            tab === 'Customers' &&
            (access.enabled('RESERVATIONS') || access.enabled('MEMBERSHIPS'))
          "
          class="primary"
          :disabled="!access.selected"
          @click="customerDialog?.open()"
        >
          <UIcon name="i-lucide-user-plus" />Create customer account
        </button>
        <button
          v-else-if="tab !== 'Customers'"
          class="primary"
          :disabled="!access.branches.length"
          @click="open()"
        >
          <UIcon name="i-lucide-user-plus" />Create staff account
        </button>
      </div>
    </div>
    <div class="groups" role="group" aria-label="User groups">
      <button
        v-for="group in tabs"
        :key="group"
        :aria-pressed="tab === group"
        @click="switchTab(group)"
      >
        {{ group }}
      </button>
    </div>
    <CustomerDialog
      v-if="access.selected"
      ref="customerDialog"
      :branch="access.selected"
      @created="customerSaved"
      @updated="customerSaved()"
    />
    <p v-if="notice" role="status">{{ notice }}</p>
    <div class="sheet">
      <div class="filters">
        <label
          >Find a user<input
            type="search"
            v-model="search"
            placeholder="Search by email"
        /></label>
        <label v-if="tab !== 'Customers'"
          >Role<select v-model="filter">
            <option value="">All roles</option>
            <option
              v-for="r in tab === 'Staff' ? employeeRole.options : role.options"
              :key="r"
              :value="r"
            >
              {{ labels[r] }}
            </option>
          </select></label
        >
      </div>
      <p v-if="loading" role="status">Loading users…</p>
      <p v-else-if="failed" role="alert">
        Could not load users. <button @click="load">Retry</button>
      </p>
      <p v-else-if="!matches.length">No users match your search.</p>
      <ul v-else>
        <li v-for="user in matches" :key="user.userId">
          <div class="user-id">
            <span class="avatar" aria-hidden="true">{{
              user.email.slice(0, 1).toUpperCase()
            }}</span>
            <div>
              <strong>{{ user.email }}</strong>
              <p>{{ scope(user) }}</p>
            </div>
          </div>
          <span class="badge" :data-role="user.role">{{
            labels[user.role]
          }}</span>
          <div class="action">
            <button
              v-if="employeeRole.safeParse(user.role).success"
              @click="editing = user"
            >
              Roles &amp; permissions
            </button>
            <button
              v-if="user.role === 'CUSTOMER' && access.enabled('MEMBERSHIPS')"
              :disabled="!access.selected"
              @click="customerDialog?.open(user)"
            >
              Change membership
            </button>
            <button
              v-else-if="
                employeeRole.safeParse(user.role).success &&
                access.branches.some((b) => !user.branchIds.includes(b.id))
              "
              @click="open(user)"
            >
              Grant access
            </button>
          </div>
        </li>
      </ul>
    </div>
    <EmployeeAccess
      v-if="editing"
      :user="editing"
      :business-id="businessId"
      @close="editing = undefined"
      @saved="savedAccess"
    />
    <dialog
      ref="dialog"
      aria-labelledby="user-title"
      @cancel="saving && $event.preventDefault()"
      @close="password = ''"
    >
      <form @submit.prevent="save">
        <fieldset :disabled="saving">
          <div class="floor-head">
            <h3 id="user-title">
              {{ target ? 'Grant branch access' : 'Create staff account' }}
            </h3>
            <button type="button" aria-label="Close" @click="dialog?.close()">
              <UIcon name="i-lucide-x" />
            </button>
          </div>
          <p v-if="target">{{ target.email }} · {{ labels[target.role] }}</p>
          <template v-else>
            <label
              >Email address<input
                type="email"
                v-model.trim="email"
                required
                maxlength="254"
                autocomplete="off"
            /></label>
            <label
              >Password (16 characters minimum)<input
                type="password"
                v-model="password"
                required
                minlength="16"
                maxlength="256"
                autocomplete="new-password"
            /></label>
            <label
              >Staff role<select v-model="job">
                <option v-for="r in employeeRole.options" :key="r" :value="r">
                  {{ labels[r] }}
                </option>
              </select></label
            >
          </template>
          <label
            >Branch<select v-model="branchId" required>
              <option v-for="b in choices" :key="b.id" :value="b.id">
                {{ b.name }}
              </option>
            </select></label
          >
          <label
            >Reason<input v-model.trim="reason" maxlength="160" required
          /></label>
          <p v-if="error" role="alert">{{ error }}</p>
          <button class="primary" :disabled="!branchId || !reason">
            {{
              saving ? 'Saving…' : target ? 'Grant access' : 'Create account'
            }}
          </button>
        </fieldset>
      </form>
    </dialog>
  </section>
</template>
<style scoped>
.users,
.sheet {
  display: grid;
  gap: var(--gap);
  min-width: 0;
}
.groups {
  display: flex;
  gap: 0.4rem;
  flex-wrap: wrap;
}
.groups button[aria-pressed='true'] {
  background: var(--tint);
  color: var(--accent);
  border-color: var(--accent);
}
.filters label:only-child {
  grid-column: 1/-1;
}
.commands {
  flex-wrap: wrap;
}
.sheet,
dialog {
  background: var(--surface);
  border: 1px solid var(--edge);
  border-radius: var(--radius);
  box-shadow: var(--shadow);
  overflow-wrap: anywhere;
}
.sheet {
  padding: var(--pad);
}
.filters,
li {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(9rem, 20%);
  gap: var(--tile-gap);
  align-items: center;
}
li {
  grid-template-columns: minmax(0, 1fr) 7rem 13rem;
  border-top: 1px solid var(--edge);
  padding: 1rem 0;
}
li:last-child {
  padding-bottom: 0;
}
.badge {
  background: var(--tint);
  color: var(--accent);
  padding: 0.3rem 0.7rem;
  font-weight: 650;
  border-radius: 1rem;
  justify-self: start;
}
.user-id {
  display: flex;
  align-items: center;
  gap: 0.8rem;
  min-width: 0;
}
.user-id .avatar {
  flex: none;
}
.user-id p {
  font-size: 0.85rem;
}
.badge {
  font-size: 0.8rem;
}
.badge[data-role='OWNER'] {
  background: var(--club);
  color: white;
}
.badge[data-role='CUSTOMER'] {
  color: var(--blue);
  background: color-mix(in srgb, var(--blue) 10%, var(--surface));
}
.action {
  display: grid;
  gap: 0.5rem;
  justify-self: end;
}
dialog {
  width: min(92vw, 30rem);
  margin: auto;
  color: var(--ink);
  max-height: 90dvh;
}
dialog::backdrop {
  background: #061e238c;
  backdrop-filter: blur(5px);
}
h3 {
  font-size: 1.15rem;
  font-weight: 700;
}
@media (max-width: 620px) {
  .filters {
    grid-template-columns: 1fr;
  }
  li {
    grid-template-columns: 1fr auto;
    gap: 0.6rem;
  }
  li > div:first-child {
    grid-column: 1/-1;
  }
  .action button,
  .groups button {
    padding-inline: 0.55rem;
    font-size: 0.85rem;
  }
  .commands {
    gap: 0.5rem;
  }
}
</style>
