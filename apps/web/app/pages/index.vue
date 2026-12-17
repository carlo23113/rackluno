<script setup lang="ts">
defineOptions({ name: 'BranchHome' })
import { useAccess } from '../stores/access'
const access = useAccess()
onMounted(() => {
  if (!access.user) void access.reload()
})
const reporting = ref(false)
const bookings = ref(false)
const canReport = computed(
  () =>
    (access.branches.length > 0 || (reporting.value && access.busy)) &&
    ['OWNER', 'MANAGER'].includes(access.membership?.role ?? ''),
)
watch(
  () => access.membership?.businessId,
  () => {
    reporting.value = false
    bookings.value = false
  },
)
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
    <div class="toolbar">
      <div>
        <p class="kicker">Branch home</p>
        <h1>{{ access.membership?.name }}</h1>
        <p>{{ access.user?.email }}</p>
      </div>
      <button
        v-if="canReport"
        :disabled="access.busy"
        class="primary"
        @click="reporting = !reporting"
      >
        {{ reporting ? 'Back to floor' : 'Reports' }}
      </button>
      <button :disabled="access.busy" @click="access.reload()">
        <UIcon name="i-lucide-refresh-cw" /> Refresh permissions
      </button>
    </div>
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
      <LazyOwnerReports
        v-if="reporting && canReport && access.membership"
        :key="access.membership.businessId"
        :business-id="access.membership.businessId"
      />
      <template v-else>
        <section class="current">
          <div>
            <p class="kicker">Selected branch</p>
            <h2>{{ access.selected?.name ?? 'No branch assigned' }}</h2>
            <span v-if="access.membership" class="role">{{
              access.membership.role.toLowerCase()
            }}</span>
          </div>
          <label v-if="access.branches.length"
            >Switch branch
            <select
              :value="access.selected?.id"
              @change="access.select(choice($event))"
            >
              <option v-for="b in access.branches" :key="b.id" :value="b.id">
                {{ b.name }}
              </option>
            </select>
          </label>
          <p v-else>Ask your owner for branch access.</p>
          <button
            v-if="
              access.selected &&
              ['OWNER', 'MANAGER', 'CASHIER'].includes(
                access.membership?.role ?? '',
              )
            "
            @click="bookings = !bookings"
          >
            {{ bookings ? 'Return to floor' : 'Bookings' }}
          </button>
        </section>
        <BookingPanel
          v-if="
            access.selected &&
            access.membership &&
            (bookings || access.membership.role === 'CUSTOMER')
          "
          :key="access.selected.id"
          :role="access.membership.role"
          :branch="access.selected"
          @started="bookings = false"
        />
        <LiveFloor
          v-else-if="access.selected && access.membership"
          :key="access.selected.id"
          :branch="access.selected"
          :role="access.membership.role"
        />
        <div
          v-if="!bookings && access.membership?.role === 'OWNER'"
          class="cards"
        >
          <form @submit.prevent="create">
            <h2>Create a branch</h2>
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
            <h2>Staff at {{ access.selected.name }}</h2>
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
