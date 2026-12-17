<script setup lang="ts">
defineProps<{ title: string; columns: string[]; rows: (string | number)[][] }>()
</script>
<template>
  <section class="panel">
    <h3>{{ title }}</h3>
    <div
      v-if="rows.length"
      class="scroll"
      tabindex="0"
      role="region"
      :aria-label="title"
    >
      <table :aria-label="title">
        <thead>
          <tr>
            <th v-for="column in columns" :key="column" scope="col">
              {{ column }}
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(row, i) in rows" :key="i">
            <th scope="row">{{ row[0] }}</th>
            <td v-for="(cell, j) in row.slice(1)" :key="j">{{ cell }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <p v-else>No records in this period.</p>
  </section>
</template>
<style scoped>
.scroll {
  overflow: auto;
  max-height: 23rem;
}
table {
  width: 100%;
  text-align: right;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
th,
td {
  padding: 0.75rem;
  border-bottom: 1px solid var(--edge);
}
th:first-child {
  text-align: left;
}
thead th {
  position: sticky;
  top: 0;
  background: var(--surface);
  color: var(--muted);
  font-size: 0.88rem;
}
</style>
