<script setup lang="ts">
import {
  employeeRole,
  permission,
  permissionLabels,
  rolePermissions,
  updateAccess,
  type DirectoryUser,
} from '@rackluno/shared'
import { useAccess, ApiError } from '../stores/access'
const props = defineProps<{ user: DirectoryUser; businessId: string }>()
const emit = defineEmits<{ close: []; saved: [] }>()
const access = useAccess()
const dialog = ref<HTMLDialogElement>()
const job = ref(employeeRole.parse(props.user.role))
const rights = ref([...props.user.permissions])
const branches = ref([...props.user.branchIds])
const reason = ref('')
const error = ref('')
const busy = ref(false)
function reset() {
  rights.value = rolePermissions(job.value)
}
watch(job, reset)
watch(rights, (current) => {
  if (
    !current.includes('OPERATIONS') &&
    current.some((p) => p === 'TABLES' || p === 'REGISTER_ADMIN')
  )
    rights.value = current.filter(
      (p) => p !== 'TABLES' && p !== 'REGISTER_ADMIN',
    )
})
async function save() {
  const command = updateAccess.safeParse({
    role: job.value,
    permissions: rights.value,
    branchIds: branches.value,
    version: props.user.accessVersion,
    userId: props.user.userId,
    reason: reason.value,
  })
  if (!command.success) {
    error.value = 'Check the selections and enter a reason.'
    return
  }
  busy.value = true
  try {
    await access.floorRequest(
      '/businesses/' + props.businessId + '/users/access',
      command.data,
    )
    emit('saved')
  } catch (e) {
    error.value =
      e instanceof ApiError && e.status === 409
        ? 'Access changed or a shift is open. Refresh the directory and close affected shifts before retrying.'
        : 'Could not save access. Refresh the directory and try again.'
  } finally {
    busy.value = false
  }
}
onMounted(() => dialog.value?.showModal())
</script>
<template>
  <dialog
    ref="dialog"
    aria-labelledby="access-title"
    @close="emit('close')"
    @cancel="busy && $event.preventDefault()"
  >
    <form @submit.prevent="save">
      <div class="floor-head">
        <h2 id="access-title">Roles &amp; permissions</h2>
        <button type="button" :disabled="busy" @click="dialog?.close()">
          Close
        </button>
      </div>
      <strong>{{ user.email }}</strong>
      <fieldset :disabled="busy">
        <label
          >Employee role<select v-model="job">
            <option v-for="r in employeeRole.options" :key="r" :value="r">
              {{ r[0] }}{{ r.slice(1).toLowerCase() }}
            </option>
          </select></label
        >
        <p>
          Changing the role loads its default permissions. All employees can
          view the floor and add table orders at assigned branches.
        </p>
        <section>
          <div class="floor-head">
            <h3>Permissions</h3>
            <button type="button" @click="reset">Restore role defaults</button>
          </div>
          <label class="choice" v-for="key in permission.options" :key="key"
            ><input
              type="checkbox"
              v-model="rights"
              :value="key"
              :disabled="
                (key === 'TABLES' || key === 'REGISTER_ADMIN') &&
                !rights.includes('OPERATIONS')
              "
            />{{ permissionLabels[key] }}</label
          >
          <p v-if="rights.includes('PRODUCTS')">
            Product access includes opening stock on inventory plans. Later
            stock adjustments require stock and expenses access.
          </p>
          <p v-if="!rights.includes('OPERATIONS')">
            Enable session and checkout access to grant table or register
            administration.
          </p>
        </section>
        <section>
          <h3>Assigned branches</h3>
          <label
            class="choice"
            v-for="branch in access.branches"
            :key="branch.id"
            ><input type="checkbox" v-model="branches" :value="branch.id" />{{
              branch.name
            }}</label
          >
          <p v-if="!branches.length">
            Saving will remove access to all branches.
          </p>
        </section>
        <label
          >Reason<input required maxlength="160" v-model.trim="reason"
        /></label>
        <p role="alert" v-if="error">{{ error }}</p>
        <button class="primary" :disabled="!reason">
          {{ busy ? 'Saving…' : 'Save access' }}
        </button>
      </fieldset>
    </form>
  </dialog>
</template>
<style scoped>
dialog {
  color: var(--ink);
  background: var(--surface);
  border-radius: var(--radius);
  width: min(94vw, 36rem);
  margin: auto;
  max-height: 92dvh;
  overflow: auto;
  overflow-wrap: anywhere;
}
dialog::backdrop {
  background: #061e238c;
  backdrop-filter: blur(5px);
}
.choice {
  flex-direction: row;
  align-items: center;
  min-height: 44px;
  gap: 0.8rem;
}
.choice input {
  width: 1.15rem;
  height: 1.15rem;
  min-height: 0;
  accent-color: var(--accent);
  flex: none;
}
section {
  border-top: 1px solid var(--edge);
  padding-top: 1rem;
}
p {
  font-size: 0.87rem;
}
</style>
