<script setup lang="ts">
const route = useRoute()
const tabs = [
  { id: 'tenants', label: 'Tenants', icon: 'i-lucide-building-2' },
  { id: 'plans', label: 'Plans', icon: 'i-lucide-layers' },
  { id: 'invoices', label: 'Invoices', icon: 'i-lucide-receipt-text' },
]
const current = computed(
  () => tabs.find((tab) => tab.id === route.query.view)?.id ?? 'tenants',
)
</script>
<template>
  <div class="workspace">
    <nav aria-label="Platform">
      <button
        v-for="tab in tabs"
        :key="tab.id"
        :aria-current="current === tab.id ? 'page' : undefined"
        @click="
          navigateTo({
            path: '/platform',
            query: tab.id === 'tenants' ? {} : { view: tab.id },
          })
        "
      >
        <UIcon :name="tab.icon" />{{ tab.label }}
      </button>
    </nav>
  </div>
</template>
