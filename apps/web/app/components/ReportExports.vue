<script setup lang="ts">
import { exportReport, type Snapshot } from '../reports/export'

const props = defineProps<{
  data: Snapshot
  business: string
  changed?: boolean
}>()
const busy = ref(false)
const error = ref(false)
let active = true
onUnmounted(() => {
  active = false
})

async function download(format: 'xlsx' | 'pdf') {
  if (busy.value || props.changed) return
  const snapshot = props.data
  busy.value = true
  error.value = false
  try {
    const report = exportReport(snapshot, props.business)
    const file =
      format === 'xlsx'
        ? await (await import('../reports/excel')).excelFile(report)
        : await (await import('../reports/pdf')).pdfFile(report)
    if (!active || snapshot !== props.data || props.changed) return
    const link = document.createElement('a')
    link.href = URL.createObjectURL(file)
    link.download = report.filename + '.' + format
    document.body.append(link)
    try {
      link.click()
    } finally {
      link.remove()
      setTimeout(() => URL.revokeObjectURL(link.href), 60000)
    }
  } catch {
    error.value = true
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <div
    class="exports"
    role="group"
    aria-label="Report downloads"
    :aria-busy="busy"
  >
    <button type="button" :disabled="busy || changed" @click="download('xlsx')">
      <UIcon name="i-lucide-file-spreadsheet" />Export Excel
    </button>
    <button type="button" :disabled="busy || changed" @click="download('pdf')">
      <UIcon name="i-lucide-file-text" />Export PDF
    </button>
    <p v-if="changed" role="status">
      Run the report to export your new filters.
    </p>
    <p v-else-if="busy" role="status">Preparing download…</p>
    <p v-else-if="error" role="alert">
      Could not prepare the file. Check your connection and try again.
    </p>
  </div>
</template>
<style scoped>
.exports {
  display: flex;
  align-items: center;
  gap: 0.65rem;
  flex-wrap: wrap;
}
@media (max-width: 540px) {
  button {
    flex: auto;
  }
}
</style>
