<script setup lang="ts">
defineOptions({ name: 'BranchHome' })
definePageMeta({ alias: ['/pos', '/inventory'], key: 'branch-home' })
import { useAccess } from '../stores/access'
const access = useAccess()
onMounted(() => {
  if (!access.user) void access.reload()
})
const route = useRoute()
const router = useRouter()
// Vue Router treats the paths of this shared workspace as the same route.
function showWorkspace(path: '/' | '/pos' | '/inventory', replace = false) {
  void router.push({ path, force: true, replace })
}
type Tab = 'floor' | 'calendar' | 'bookings' | 'reports'
const tab = ref<Tab>('floor')
const role = computed(() => access.membership?.role)
const customer = computed(() => role.value === 'CUSTOMER')
const canBook = computed(() =>
  ['OWNER', 'MANAGER', 'CASHIER'].includes(role.value ?? ''),
)
const manage = computed(() => ['OWNER', 'MANAGER'].includes(role.value ?? ''))
const view = computed<Tab | 'pos' | 'inventory'>({
  get() {
    if (route.path === '/inventory' && manage.value) return 'inventory'
    if (route.path === '/pos' && canBook.value) return 'pos'
    return tab.value
  },
  set(next) {
    if (next === 'pos') showWorkspace('/pos')
    else if (next === 'inventory') showWorkspace('/inventory')
    else {
      tab.value = next
      if (route.path !== '/') showWorkspace('/')
    }
  },
})
watch(
  () => [access.membership?.businessId, role.value].join('/'),
  () => {
    tab.value = 'floor'
  },
)
watchEffect(() => {
  if (!role.value) return
  if (
    (route.path === '/inventory' && !manage.value) ||
    (route.path === '/pos' && !canBook.value)
  )
    showWorkspace('/', true)
})
const name = ref('')
const reason = ref('')
const employee = ref('')
const purpose = ref('')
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
  if (!access.error) name.value = reason.value = ''
}
async function assign() {
  await access.assign(employee.value, purpose.value)
  if (!access.error) employee.value = purpose.value = ''
}
function choice(event: Event) {
  return (event.target as HTMLSelectElement).value
}
</script>
<template>
  <main class="home" :aria-busy="access.busy">
    <p v-if="access.error" role="alert">{{ access.error }}</p>
    <p role="status">{{ access.busy ? 'Loading…' : access.notice }}</p>
    <fieldset v-if="access.user" :disabled="access.busy">
      <label v-if="access.user.memberships.length > 1"
        >Business
        <select
          :value="access.membership?.businessId"
          @change="access.reload(choice($event))"
        >
          <option
            v-for="m in access.user.memberships"
            :key="m.businessId"
            :value="m.businessId"
          >
            {{ m.name }}
          </option>
        </select>
      </label>
      <div class="workspace">
        <section v-if="view !== 'reports'" class="branch-switch">
          <UIcon name="i-lucide-map-pin" />
          <h2>{{ access.selected?.name ?? 'No branch assigned' }}</h2>
          <template v-if="access.branches.length">
            <UIcon name="i-lucide-chevron-down" />
            <select
              aria-label="Switch branch"
              :value="access.selected?.id"
              @change="access.select(choice($event))"
            >
              <option v-for="b in access.branches" :key="b.id" :value="b.id">
                {{ b.name }}
              </option>
            </select>
          </template>
        </section>
        <nav
          v-if="access.branches.length && (canBook || customer)"
          aria-label="Workspace"
        >
          <button
            v-if="!customer"
            :aria-current="view === 'floor' ? 'page' : undefined"
            @click="view = 'floor'"
          >
            <UIcon name="i-lucide-layout-grid" />{{
              view === 'reports' ? 'Back to floor' : 'Floor'
            }}
          </button>
          <button
            v-if="canBook"
            :aria-current="view === 'pos' ? 'page' : undefined"
            @click="view = 'pos'"
          >
            <UIcon name="i-lucide-shopping-bag" />POS
          </button>
          <button
            :aria-current="view === 'calendar' ? 'page' : undefined"
            @click="view = 'calendar'"
          >
            <UIcon name="i-lucide-calendar-days" />Calendar
          </button>
          <button
            :aria-current="
              view === 'bookings' || (customer && view === 'floor')
                ? 'page'
                : undefined
            "
            @click="view = 'bookings'"
          >
            <UIcon name="i-lucide-book-open" />Bookings
          </button>
          <button
            v-if="manage"
            :aria-current="view === 'inventory' ? 'page' : undefined"
            @click="view = 'inventory'"
          >
            <UIcon name="i-lucide-package" />Stock &amp; expenses
          </button>
          <button
            v-if="manage"
            :aria-current="view === 'reports' ? 'page' : undefined"
            @click="view = 'reports'"
          >
            <UIcon name="i-lucide-chart-no-axes-combined" />Reports
          </button>
        </nav>
      </div>
      <p v-if="!access.branches.length && !access.busy">
        Ask your owner for branch access.
      </p>
      <LazyOwnerReports
        v-if="view === 'reports' && manage && access.membership"
        :key="access.membership.businessId"
        :business-id="access.membership.businessId"
      />
      <template v-else>
        <LazyPosPage
          v-if="view === 'pos' && canBook && access.selected"
          :branch="access.selected"
          :key="access.selected.id"
          :manage="manage"
        />
        <LazyInventoryPanel
          v-else-if="view === 'inventory' && manage && access.selected"
          :key="access.selected.id"
          :branch="access.selected"
        />
        <LazyTableCalendar
          v-else-if="
            view === 'calendar' && access.selected && (canBook || customer)
          "
          :key="access.selected.id"
          :branch="access.selected"
          :customer="customer"
        />
        <BookingPanel
          v-else-if="
            access.selected &&
            access.membership &&
            ((view === 'bookings' && canBook) || customer)
          "
          :key="access.selected.id"
          :role="access.membership.role"
          :branch="access.selected"
          @started="view = 'floor'"
        />
        <LiveFloor
          v-else-if="access.selected && access.membership"
          :key="access.selected.id"
          :branch="access.selected"
          :role="access.membership.role"
        />
        <div
          v-if="view === 'floor' && access.membership?.role === 'OWNER'"
          class="cards admin"
        >
          <form @submit.prevent="create">
            <h2><UIcon name="i-lucide-store" />Create a branch</h2>
            <label
              >Branch name<input v-model.trim="name" required maxlength="80"
            /></label>
            <label
              >Creation reason<input
                v-model.trim="reason"
                required
                maxlength="160"
            /></label>
            <button class="primary" :disabled="!name || !reason">
              Create branch
            </button>
          </form>
          <form v-if="access.selected" @submit.prevent="assign">
            <h2>
              <UIcon name="i-lucide-users" />Staff at {{ access.selected.name }}
            </h2>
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
            <p
              v-for="p in access.people.filter((p) =>
                p.branchIds.includes(access.selected?.id ?? ''),
              )"
              :key="p.userId"
            >
              {{ p.email }} · {{ p.role }}
            </p>
          </form>
        </div>
      </template>
    </fieldset>
  </main>
</template>
