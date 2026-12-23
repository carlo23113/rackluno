<script setup lang="ts">
defineOptions({ name: 'BranchHome' })
definePageMeta({
  alias: [
    '/pos',
    '/sales',
    '/products',
    '/inventory',
    '/branches',
    '/users',
    '/tables',
    '/audit',
    '/settings',
    '/billing',
    '/subscription',
  ],
  key: 'branch-home',
})
import { defineAsyncComponent } from 'vue'
import { useAccess } from '../stores/access'
const SalesHistoryPage = defineAsyncComponent(
  () => import('../components/SalesHistory.vue'),
)
const access = useAccess()
onMounted(() => {
  if (!access.user) void access.reload()
})
const route = useRoute()
const router = useRouter()
// Vue Router treats the paths of this shared workspace as the same route.
function showWorkspace(
  path:
    | '/'
    | '/pos'
    | '/sales'
    | '/products'
    | '/inventory'
    | '/branches'
    | '/users'
    | '/tables'
    | '/audit'
    | '/settings'
    | '/billing'
    | '/subscription',
  replace = false,
) {
  void router.push({ path, force: true, replace })
}
type Tab = 'floor' | 'calendar' | 'bookings' | 'reports'
const navigation = ref<HTMLElement>()
function revealCurrentPage() {
  const nav = navigation.value
  const current = nav?.querySelector<HTMLElement>('[aria-current]')
  if (!nav || !current) return
  const bounds = nav.getBoundingClientRect()
  const item = current.getBoundingClientRect()
  if (item.left < bounds.left || item.right > bounds.right)
    nav.scrollLeft += item.left - bounds.left - (bounds.width - item.width) / 2
}
const tab = ref<Tab>('floor')
const role = computed(() => access.membership?.role)
const owner = computed(() => role.value === 'OWNER')
const customer = computed(() => role.value === 'CUSTOMER')
const permissions = computed(() => access.membership?.permissions ?? [])
const operator = computed(() => permissions.value.includes('OPERATIONS'))
const pos = computed(() => operator.value && access.enabled('POS'))
const products = computed(
  () => access.enabled('POS') && permissions.value.includes('PRODUCTS'),
)
const reservations = computed(
  () => access.enabled('RESERVATIONS') && (operator.value || customer.value),
)
const bookings = computed(
  () =>
    reservations.value ||
    (operator.value &&
      access.enabled('MEMBERSHIPS') &&
      access.enabled('TIMERS')),
)
const manage = computed(() => permissions.value.includes('TABLES'))
const inventory = computed(
  () => access.enabled('INVENTORY') && permissions.value.includes('INVENTORY'),
)
const { count: stockAlerts, update: updateAlerts } = useStockAlerts(inventory)
const audit = computed(
  () =>
    permissions.value.includes('AUDIT') &&
    (owner.value || access.branches.length > 0),
)
const reports = computed(
  () => access.enabled('REPORTS') && permissions.value.includes('REPORTS'),
)
const view = computed<
  | Tab
  | 'pos'
  | 'sales'
  | 'products'
  | 'inventory'
  | 'branches'
  | 'users'
  | 'tables'
  | 'audit'
  | 'settings'
  | 'billing'
  | 'subscription'
>({
  get() {
    if (route.path === '/subscription' && owner.value) return 'subscription'
    if (route.path === '/audit' && audit.value) return 'audit'
    if (route.path === '/settings' && owner.value) return 'settings'
    if (route.path === '/billing' && owner.value) return 'billing'
    if (route.path === '/tables' && manage.value) return 'tables'
    if (route.path === '/users' && owner.value) return 'users'
    if (route.path === '/branches' && owner.value) return 'branches'
    if (route.path === '/inventory' && inventory.value) return 'inventory'
    if (route.path === '/products' && products.value) return 'products'
    if (route.path === '/pos' && pos.value) return 'pos'
    if (route.path === '/sales' && pos.value) return 'sales'
    return tab.value
  },
  set(next) {
    if (next === 'subscription') showWorkspace('/subscription')
    else if (next === 'audit') showWorkspace('/audit')
    else if (next === 'settings') showWorkspace('/settings')
    else if (next === 'billing') showWorkspace('/billing')
    else if (next === 'tables') showWorkspace('/tables')
    else if (next === 'users') showWorkspace('/users')
    else if (next === 'branches') showWorkspace('/branches')
    else if (next === 'products') showWorkspace('/products')
    else if (next === 'pos') showWorkspace('/pos')
    else if (next === 'sales') showWorkspace('/sales')
    else if (next === 'inventory') showWorkspace('/inventory')
    else {
      tab.value = next
      if (route.path !== '/') showWorkspace('/')
    }
  },
})
watch(
  () =>
    [
      access.membership?.businessId,
      role.value,
      permissions.value.join(),
      access.membership?.entitlements.features.join(),
    ].join('/'),
  () => {
    tab.value = 'floor'
  },
)
watch([view, role], revealCurrentPage, { flush: 'post' })
onMounted(revealCurrentPage)
watch(
  () => access.membership?.access.allowed,
  (allowed, previous) => {
    if (allowed && previous === false && route.path === '/subscription')
      showWorkspace('/', true)
  },
)
watchEffect(() => {
  if (access.user?.platformOwner) {
    void navigateTo('/platform', { replace: true })
    return
  }
  if (!role.value) return
  if (!access.membership?.access.allowed) {
    if (route.path !== '/subscription') showWorkspace('/subscription', true)
    return
  }
  if (route.path === '/subscription') {
    if (!owner.value) showWorkspace('/', true)
    return
  }
  if (
    owner.value &&
    !access.busy &&
    !access.error &&
    !access.branches.length &&
    !['/branches', '/settings', '/billing', '/audit'].includes(route.path)
  ) {
    showWorkspace('/branches', true)
    return
  }
  if (
    (['/users', '/branches', '/settings', '/billing'].includes(route.path) &&
      !owner.value) ||
    (route.path === '/audit' && !access.busy && !audit.value) ||
    (route.path === '/tables' && !manage.value) ||
    (route.path === '/inventory' && !inventory.value) ||
    (route.path === '/products' && !products.value) ||
    (['/pos', '/sales'].includes(route.path) && !pos.value)
  )
    showWorkspace('/', true)
})
function choice(event: Event) {
  return (event.target as HTMLSelectElement).value
}
</script>
<template>
  <main
    :class="
      access.membership && !access.membership.access.allowed
        ? 'subscription-lock'
        : 'home'
    "
    :aria-busy="access.busy"
  >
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
      <LazyTenantSubscription
        v-if="access.membership && !access.membership.access.allowed"
        :key="access.membership.businessId"
        :member="access.membership"
      />
      <template v-else-if="access.membership">
        <p v-if="access.membership.access.state === 'GRACE'" role="status">
          Payment is due. Workspace access ends after
          {{ access.membership.access.through }} Manila time.
        </p>
        <div class="workspace">
          <section
            v-if="view !== 'reports' && view !== 'audit'"
            class="branch-switch"
          >
            <UIcon name="i-lucide-map-pin" />
            <div class="branch-label">
              <small>Branch</small>
              <h2>{{ access.selected?.name ?? 'No branch assigned' }}</h2>
            </div>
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
            v-if="owner || access.branches.length"
            ref="navigation"
            aria-label="Workspace"
          >
            <template v-if="access.branches.length">
              <span class="nav-label">{{
                customer ? 'My club' : 'Operations'
              }}</span>
              <button
                v-if="!customer"
                :aria-current="
                  view === 'floor' || view === 'tables' ? 'page' : undefined
                "
                @click="view = 'floor'"
              >
                <UIcon name="i-lucide-layout-grid" />{{
                  view === 'reports' ? 'Back to floor' : 'Floor'
                }}
              </button>
              <button
                v-if="pos"
                :aria-current="view === 'pos' ? 'page' : undefined"
                @click="view = 'pos'"
              >
                <UIcon name="i-lucide-shopping-bag" />POS
              </button>
              <button
                v-if="pos"
                :aria-current="view === 'sales' ? 'page' : undefined"
                @click="view = 'sales'"
              >
                <UIcon name="i-lucide-receipt-text" />Sales history
              </button>
              <button
                v-if="reservations"
                :aria-current="view === 'calendar' ? 'page' : undefined"
                @click="view = 'calendar'"
              >
                <UIcon name="i-lucide-calendar-days" />Calendar
              </button>
              <button
                v-if="bookings"
                :aria-current="
                  view === 'bookings' || (customer && view === 'floor')
                    ? 'page'
                    : undefined
                "
                @click="view = 'bookings'"
              >
                <UIcon name="i-lucide-book-open" />{{
                  reservations ? 'Bookings' : 'Member walk-ins'
                }}
              </button>
              <button
                v-if="products"
                :aria-current="view === 'products' ? 'page' : undefined"
                @click="view = 'products'"
              >
                <UIcon name="i-lucide-tags" />Products
              </button>
              <button
                v-if="inventory"
                :aria-description="
                  stockAlerts ? stockAlerts + ' stock alerts' : undefined
                "
                :aria-current="view === 'inventory' ? 'page' : undefined"
                @click="view = 'inventory'"
              >
                <UIcon name="i-lucide-package" />Stock &amp; expenses
                <span
                  v-if="stockAlerts"
                  class="pending-total"
                  aria-hidden="true"
                  :title="stockAlerts + ' stock alerts'"
                  >{{ stockAlerts }}</span
                >
              </button>
              <button
                v-if="reports"
                :aria-current="view === 'reports' ? 'page' : undefined"
                @click="view = 'reports'"
              >
                <UIcon name="i-lucide-chart-no-axes-combined" />Reports
              </button>
            </template>
            <button
              v-if="audit"
              :aria-current="view === 'audit' ? 'page' : undefined"
              @click="view = 'audit'"
            >
              <UIcon name="i-lucide-history" />Audit log
            </button>
            <span v-if="owner" class="nav-label admin-start"
              >Administration</span
            >
            <button
              v-if="owner"
              :aria-current="view === 'branches' ? 'page' : undefined"
              @click="view = 'branches'"
            >
              <UIcon name="i-lucide-store" />Branches
            </button>
            <button
              v-if="owner && access.branches.length"
              :aria-current="view === 'users' ? 'page' : undefined"
              @click="view = 'users'"
            >
              <UIcon name="i-lucide-users" />Users
            </button>
            <button
              v-if="owner"
              :aria-current="view === 'settings' ? 'page' : undefined"
              @click="view = 'settings'"
            >
              <UIcon name="i-lucide-settings" />Settings
            </button>
            <button
              v-if="owner"
              :aria-current="view === 'billing' ? 'page' : undefined"
              @click="view = 'billing'"
            >
              <UIcon name="i-lucide-clock" />Billing rules
            </button>
            <button
              v-if="owner"
              :aria-current="view === 'subscription' ? 'page' : undefined"
              @click="view = 'subscription'"
            >
              <UIcon name="i-lucide-credit-card" />Subscription
            </button>
          </nav>
        </div>
        <p v-if="!owner && !access.branches.length && !access.busy">
          Ask your owner for branch access.
        </p>
        <LazyTenantSubscription
          v-if="view === 'subscription' && owner"
          :key="access.membership.businessId"
          :member="access.membership"
        />
        <LazyAuditLog
          v-else-if="view === 'audit' && audit"
          :key="
            [
              access.membership.businessId,
              role,
              ...access.branches.map((b) => b.id),
            ].join('/')
          "
          :business-id="access.membership.businessId"
          :locations="access.branches"
          :global-access="owner"
        />
        <LazyStoreSettings
          v-else-if="view === 'settings' && owner"
          :key="access.membership.businessId"
          :business-id="access.membership.businessId"
        />
        <LazyBillingSettings
          v-else-if="view === 'billing' && owner && access.membership"
          :key="access.membership.businessId"
          :business-id="access.membership.businessId"
        />
        <LazyManageTables
          v-else-if="view === 'tables' && manage && access.selected"
          :key="access.selected.id"
          :branch="access.selected"
        />
        <LazyUsersPage
          v-else-if="view === 'users' && owner && access.membership"
          :key="access.membership.businessId"
          :business-id="access.membership.businessId"
        />
        <LazyBranchesPage
          @settings="view = 'settings'"
          v-else-if="view === 'branches' && owner"
          :key="access.membership?.businessId"
        />
        <LazyOwnerReports
          v-else-if="view === 'reports' && reports && access.membership"
          :key="access.membership.businessId"
          :business-id="access.membership.businessId"
        />
        <template v-else>
          <LazyProductsPage
            v-if="view === 'products' && products && access.selected"
            :key="access.selected.id"
            :branch="access.selected"
          />
          <SalesHistoryPage
            v-else-if="view === 'sales' && pos && access.selected"
            :key="access.selected.id + permissions.includes('REGISTER_ADMIN')"
            :branch="access.selected"
            :manage="permissions.includes('REGISTER_ADMIN')"
          />
          <LazyPosPage
            v-else-if="view === 'pos' && pos && access.selected"
            :branch="access.selected"
            :key="access.selected.id"
            :manage="permissions.includes('REGISTER_ADMIN')"
          />
          <LazyInventoryPanel
            @alerts="updateAlerts"
            v-else-if="view === 'inventory' && inventory && access.selected"
            :key="access.selected.id"
            :branch="access.selected"
          />
          <LazyTableCalendar
            v-else-if="view === 'calendar' && access.selected && reservations"
            :key="access.selected.id"
            :branch="access.selected"
            :customer="customer"
          />
          <BookingPanel
            v-else-if="
              access.selected &&
              access.membership &&
              bookings &&
              (view === 'bookings' || customer)
            "
            :key="access.selected.id"
            :role="access.membership.role"
            :branch="access.selected"
            @started="view = 'floor'"
          />
          <p v-else-if="customer">
            Reservations are unavailable on this subscription.
          </p>
          <LiveFloor
            v-else-if="access.selected && access.membership"
            :key="access.selected.id"
            :branch="access.selected"
            :permissions="permissions"
          />
        </template>
      </template>
    </fieldset>
  </main>
</template>
<style scoped>
.subscription-lock {
  max-width: 60rem;
  margin: 3rem auto;
  padding: 1rem;
}
</style>
