<script setup lang="ts">
defineProps<{ pending: number }>()
const route = useRoute()
const tabs = [
  { id: 'tenants', label: 'Tenants', icon: 'i-lucide-building-2' },
  { id: 'plans', label: 'Plans', icon: 'i-lucide-layers' },
  { id: 'invoices', label: 'Invoices', icon: 'i-lucide-receipt-text' },
  { id: 'monitoring', label: 'Monitoring', icon: 'i-lucide-activity' },
  { id: 'audit', label: 'Audit log', icon: 'i-lucide-history' },
]
const current = computed(
  () => tabs.find((tab) => tab.id === route.query.view)?.id ?? 'tenants',
)
</script>
<template>
  <div class="workspace">
    <nav aria-label="Platform">
      <span class="nav-label">Platform management</span>
      <button
        v-for="tab in tabs"
        :key="tab.id"
        :aria-description="
          tab.id === 'invoices' && pending
            ? pending + ' payments awaiting review'
            : undefined
        "
        :aria-current="current === tab.id ? 'page' : undefined"
        @click="
          navigateTo({
            path: '/platform',
            query: tab.id === 'tenants' ? {} : { view: tab.id },
          })
        "
      >
        <UIcon :name="tab.icon" />{{ tab.label
        }}<span
          v-if="tab.id === 'invoices' && pending"
          aria-hidden="true"
          class="pending-total"
          :title="pending + ' awaiting review'"
          >{{ pending }}</span
        >
      </button>
    </nav>
  </div>
</template>
