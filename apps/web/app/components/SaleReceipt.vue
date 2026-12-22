<script setup lang="ts">
import type { Receipt } from '@rackluno/shared'
const props = defineProps<{ sale: Receipt }>()
const duration = computed(() => {
  const seconds = Math.floor(props.sale.activeMs / 1000)
  return [
    Math.floor(seconds / 3600),
    Math.floor(seconds / 60) % 60,
    seconds % 60,
  ]
    .map((n) => String(n).padStart(2, '0'))
    .join(':')
})
</script>
<template>
  <article class="sale">
    <AppLogo />
    <template v-if="sale.storeDetails">
      <strong>{{ sale.storeDetails.businessName }}</strong>
      <span v-if="sale.storeDetails.address">{{
        sale.storeDetails.address
      }}</span>
      <span v-if="sale.storeDetails.phone">{{ sale.storeDetails.phone }}</span>
      <span v-if="sale.storeDetails.contactEmail">{{
        sale.storeDetails.contactEmail
      }}</span>
      <span v-if="sale.storeDetails.openingHours">{{
        sale.storeDetails.openingHours
      }}</span>
    </template>
    <strong>{{ sale.branchName }} · {{ sale.tableName }}</strong>
    <p>Receipt {{ sale.id }}</p>
    <p>{{ localStamp(sale.issuedAt) }} · Manila</p>
    <p>Cashier {{ sale.cashier }}</p>
    <strong v-if="sale.refundedAt"
      >Refunded in full · {{ localStamp(sale.refundedAt) }}</strong
    >
    <div v-if="sale.sessionId" class="ledger-row">
      <span
        >Play · {{ duration
        }}<template v-if="sale.pricing?.package">
          · {{ sale.pricing.package.name }}</template
        ><template v-else> at {{ php(sale.hourly) }}/hr</template></span
      ><span>{{ php(sale.fee + sale.discount) }}</span>
    </div>
    <p v-if="sale.pricing">
      Minimum {{ php(sale.pricing.minimum) }} ·
      {{ sale.pricing.graceMinutes }} min grace ·
      {{ sale.pricing.rounding.toLowerCase() }} increments{{
        sale.pricing.happyHour ? ' · Happy hour' : ''
      }}
    </p>
    <p v-if="sale.overtimeMs">
      Chargeable extra time {{ (sale.overtimeMs / 60000).toFixed(1) }} min at
      {{ php(sale.pricing?.overtimeHourly || sale.hourly) }}/hr
    </p>
    <div v-if="sale.discountPercent" class="ledger-row">
      <span>Member discount · {{ sale.discountPercent }}%</span
      ><span>−{{ php(sale.discount) }}</span>
    </div>
    <div v-for="line in sale.items" :key="line.id" class="ledger-row">
      <span>{{ line.name }} · {{ line.quantity }} × {{ php(line.price) }}</span
      ><span>{{ php(line.price * line.quantity) }}</span>
    </div>
    <strong class="ledger-row grand"
      ><span>Total</span><span>{{ php(sale.total) }}</span></strong
    >
    <div v-for="p in sale.payments" :key="p.method" class="ledger-row">
      <span
        >{{ methodNames[p.method] }} ·
        {{ p.source === 'MANUAL' ? 'Manual' : 'Gateway confirmed' }}</span
      ><span>{{ php(p.amount) }}</span>
    </div>
    <p v-if="sale.payments.some((p) => p.source === 'MANUAL')">
      Manual entries do not confirm a gateway transaction.
    </p>
    <p v-if="sale.storeDetails?.receiptFooter">
      {{ sale.storeDetails.receiptFooter }}
    </p>
  </article>
</template>
<style scoped>
.sale {
  overflow-wrap: anywhere;
}
</style>
