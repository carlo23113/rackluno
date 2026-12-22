<script setup lang="ts">
import {
  hoursLabel,
  storeSettings,
  saveStoreSettings,
  receiptDetails,
  type StoreSettings,
  type SaveStoreSettings,
} from '@rackluno/shared'
import { ApiError, useAccess } from '../stores/access'

const props = defineProps<{ businessId: string }>()
const access = useAccess()
const path = '/businesses/' + props.businessId + '/settings'
const data = ref<StoreSettings>()
const branch = computed(() =>
  data.value?.branches.find((b) => b.id === access.selected?.id),
)
const loading = ref(false)
const saving = ref(false)
const failed = ref(false)
const notice = ref('')
const error = ref('')
const stale = ref(false)
const dialog = ref<HTMLDialogElement>()
const editingHours = ref(false)
const draft = ref<SaveStoreSettings>()
const fields = [
  { key: 'address', label: 'Address', max: 200, type: 'text' },
  { key: 'phone', label: 'Phone', max: 32, type: 'tel' },
  { key: 'contactEmail', label: 'Contact email', max: 254, type: 'email' },
  { key: 'receiptFooter', label: 'Receipt footer', max: 160, type: 'text' },
] as const
const cards = computed(() =>
  data.value
    ? [
        { title: 'Business', profile: data.value.business },
        ...(branch.value ? [{ title: 'Branch', profile: branch.value }] : []),
      ]
    : [],
)
const preview = computed(() => {
  if (!data.value || !draft.value) return
  const company =
    draft.value.scope === 'business' ? draft.value.profile : data.value.business
  const location =
    draft.value.scope === 'branch' ? draft.value.profile : branch.value
  if (!location) return
  return { ...receiptDetails(company, location), branchName: location.name }
})
async function load() {
  if (loading.value) return
  loading.value = true
  failed.value = false
  try {
    data.value = storeSettings.parse(await access.floorRequest(path))
  } catch {
    data.value = undefined
    failed.value = true
  } finally {
    loading.value = false
  }
}
function refresh() {
  if (dialog.value?.open) dialog.value.close()
  notice.value = ''
  void load()
}
function reconnect() {
  if (failed.value) void load()
}
onMounted(() => {
  void load()
  window.addEventListener('online', reconnect)
})
onUnmounted(() => window.removeEventListener('online', reconnect))
function edit(location: boolean, hours = false) {
  editingHours.value = hours
  if (!data.value) return
  if (location) {
    if (!branch.value) return
    const { id, ...profile } = branch.value
    draft.value = { scope: 'branch', branchId: id, profile, reason: '' }
  } else
    draft.value = {
      scope: 'business',
      profile: { ...data.value.business },
      reason: '',
    }
  draft.value.profile.operatingHours =
    draft.value.profile.operatingHours?.map((day) => ({ ...day })) ?? null
  notice.value = error.value = ''
  stale.value = false
  nextTick(() => dialog.value?.showModal())
}
async function save() {
  if (!draft.value || saving.value || stale.value) return
  const command = saveStoreSettings.safeParse(draft.value)
  if (!command.success) {
    const field = command.error.issues[0]?.path.at(-1)
    error.value =
      field === 'operatingHours'
        ? 'Select valid opening and closing times. Choose 24 hours for a full day.'
        : field === 'phone'
          ? 'Enter a phone number using digits, spaces, +, parentheses or hyphens.'
          : field === 'contactEmail'
            ? 'Enter a valid email address.'
            : 'Check the name, reason and contact details.'
    return
  }
  saving.value = true
  error.value = ''
  try {
    await access.floorRequest(path, command.data)
    dialog.value?.close()
    notice.value =
      command.data.scope === 'business'
        ? 'Business settings saved.'
        : 'Branch settings saved.'
    await Promise.all([load(), access.reload()])
  } catch (e) {
    stale.value = e instanceof ApiError && e.status === 412
    error.value = stale.value
      ? 'These settings changed. Reload to review the latest details before editing again.'
      : e instanceof ApiError && e.status === 409
        ? 'Another branch already uses that name.'
        : 'Save unconfirmed. Check your connection and refresh settings before retrying.'
  } finally {
    saving.value = false
  }
}
</script>
<template>
  <section class="store-settings" :aria-busy="loading || saving">
    <div class="floor-head">
      <h2>Business and branch settings</h2>
      <button :disabled="loading || saving" @click="refresh">
        <UIcon name="i-lucide-refresh-cw" />Refresh settings
      </button>
    </div>
    <p v-if="notice" role="status">{{ notice }}</p>
    <p v-if="loading" role="status">Loading settings…</p>
    <p v-else-if="failed" role="alert">
      Could not load settings. <button @click="load">Retry</button>
    </p>
    <template v-else-if="data">
      <p>
        Business details apply to all branches. Use the branch selector to
        customize a location.
      </p>
      <div class="profiles">
        <article v-for="card in cards" :key="card.title">
          <div class="scope">
            <UIcon
              :name="
                card.title === 'Branch' ? 'i-lucide-map-pin' : 'i-lucide-store'
              "
            />{{ card.title }}
          </div>
          <h3>{{ card.profile.name }}</h3>
          <dl>
            <div v-for="field in fields" :key="field.key">
              <dt>{{ field.label }}</dt>
              <dd>
                {{
                  card.profile[field.key] ||
                  data.business[field.key] ||
                  'Not set'
                }}
                <small
                  v-if="
                    card.title === 'Branch' &&
                    !card.profile[field.key] &&
                    data.business[field.key]
                  "
                  >Business default</small
                >
              </dd>
            </div>
            <div>
              <dt>Operating hours · Manila</dt>
              <dd>
                {{
                  card.profile.operatingHours
                    ? hoursLabel(card.profile.operatingHours)
                    : data.business.operatingHours
                      ? hoursLabel(data.business.operatingHours)
                      : 'Open 24 hours daily'
                }}
                <small
                  v-if="card.title === 'Branch' && !card.profile.operatingHours"
                  >Business default</small
                >
              </dd>
            </div>
          </dl>
          <button @click="edit(card.title === 'Branch')">
            Edit {{ card.title.toLowerCase() }} settings
          </button>
          <button @click="edit(card.title === 'Branch', true)">
            <UIcon name="i-lucide-clock" />{{ card.title }} operating hours
          </button>
        </article>
        <article v-if="!branch">
          <h3>Branch settings</h3>
          <p>Create a location in Branches to customize its details.</p>
        </article>
      </div>
      <p>
        Contact details and hours appear on new receipts. Earlier receipts keep
        their original details. Operating hours apply to new reservations and
        walk-ins.
      </p>
    </template>
    <dialog
      ref="dialog"
      aria-labelledby="settings-title"
      @cancel="saving && $event.preventDefault()"
      @close="draft = undefined"
    >
      <form v-if="draft && data" @submit.prevent="save">
        <fieldset :disabled="saving">
          <h3 id="settings-title">
            {{
              editingHours
                ? 'Operating hours · ' + draft.profile.name
                : draft.scope === 'business'
                  ? 'Edit business settings'
                  : 'Edit branch settings'
            }}
          </h3>
          <template v-if="editingHours">
            <OperatingHoursEditor
              v-model="draft.profile.operatingHours"
              :branch="draft.scope === 'branch'"
              :defaults="data.business.operatingHours"
            />
            <label
              >Reason for change<input
                v-model.trim="draft.reason"
                maxlength="160"
                required
            /></label>
          </template>
          <template v-else>
            <p v-if="draft.scope === 'branch'">
              Leave contact details and the footer blank to use business
              defaults.
            </p>
            <p v-else>
              These defaults appear on receipts unless a branch overrides them.
            </p>
            <div class="editor">
              <div class="fields">
                <label
                  >{{
                    draft.scope === 'business'
                      ? 'Business name'
                      : 'Branch name'
                  }}<input
                    v-model="draft.profile.name"
                    required
                    maxlength="80"
                    autofocus
                /></label>
                <label v-for="field in fields" :key="field.key"
                  >{{ field.label }}
                  <input
                    v-model="draft.profile[field.key]"
                    :type="field.type"
                    :maxlength="field.max"
                    :placeholder="
                      draft.scope === 'branch'
                        ? data.business[field.key] || 'Optional'
                        : 'Optional'
                    "
                  />
                </label>
                <label
                  v-if="
                    draft.scope === 'branch' &&
                    !draft.profile.operatingHours &&
                    !data.business.operatingHours
                  "
                  >Opening hours on receipts only<input
                    v-model="draft.profile.openingHours"
                    placeholder="Daily, 10 AM – 2 AM"
                    maxlength="120"
                /></label>
                <label
                  >Reason for change<input
                    v-model.trim="draft.reason"
                    maxlength="160"
                    required
                /></label>
              </div>
              <aside v-if="preview">
                <small>Receipt preview</small>
                <strong>{{ preview.businessName }}</strong>
                <span>{{ preview.branchName }}</span>
                <span
                  v-for="(line, i) in [
                    preview.address,
                    preview.phone,
                    preview.contactEmail,
                    preview.openingHours,
                  ].filter(Boolean)"
                  :key="i"
                  >{{ line }}</span
                >
                <p v-if="preview.receiptFooter">{{ preview.receiptFooter }}</p>
              </aside>
            </div>
          </template>
          <p v-if="error" role="alert">{{ error }}</p>
          <div class="commands">
            <button type="button" @click="dialog?.close()">Cancel</button>
            <button v-if="stale" type="button" @click="refresh">
              Reload settings
            </button>
            <button
              v-else
              class="primary"
              :disabled="!draft.reason || !draft.profile.name.trim()"
            >
              {{ saving ? 'Saving…' : 'Save settings' }}
            </button>
          </div>
        </fieldset>
      </form>
    </dialog>
  </section>
</template>
<style scoped>
.store-settings,
.profiles,
article,
.fields,
.editor,
aside,
dl {
  display: grid;
  gap: var(--gap);
  min-width: 0;
  overflow-wrap: anywhere;
}
.profiles {
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 19rem), 1fr));
}
article,
dialog {
  background: var(--surface);
  color: var(--ink);
  padding: var(--pad);
  border-radius: var(--radius);
  border: 1px solid var(--edge);
  box-shadow: var(--shadow);
}
article {
  grid-template-rows: auto auto 1fr auto auto;
}
.scope,
small {
  color: var(--accent);
  font-weight: 650;
  font-size: 0.85rem;
}
.scope {
  display: flex;
  align-items: center;
  gap: 0.45rem;
}
h3 {
  font-size: 1.25rem;
  font-weight: 700;
}
dt,
.store-settings p:not([role]) {
  color: var(--muted);
}
dl {
  align-content: start;
}
dt {
  font-size: 0.85rem;
}
dd {
  margin: 0;
}
dd small {
  display: block;
}
dialog {
  width: min(94vw, 46rem);
  max-height: 92dvh;
  margin: auto;
  overflow: auto;
}
.editor {
  grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr);
  align-items: start;
}
aside {
  background: var(--paper);
  border: 1px dashed var(--edge);
  border-radius: var(--radius);
  padding: var(--pad);
  text-align: center;
  gap: 0.4rem;
}
aside p {
  border-top: 1px dashed var(--edge);
  padding-top: 0.8rem;
  margin-top: 0.6rem;
}
.commands {
  justify-content: flex-end;
  flex-wrap: wrap;
}
@media (max-width: 640px) {
  .editor {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
