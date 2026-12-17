<script setup lang="ts">
import { init, use, type ECharts } from 'echarts/core'
import { BarChart, LineChart } from 'echarts/charts'
import {
  GridComponent,
  LegendComponent,
  TooltipComponent,
} from 'echarts/components'
import { SVGRenderer } from 'echarts/renderers'
use([
  BarChart,
  LineChart,
  GridComponent,
  LegendComponent,
  TooltipComponent,
  SVGRenderer,
])
const props = defineProps<{
  labels: string[]
  series: { name: string; data: number[] }[]
  hours?: boolean
}>()
const theme = useColorMode()
const el = ref<HTMLElement>()
let chart: ECharts | undefined
let observer: ResizeObserver | undefined
function draw() {
  if (!el.value || !chart) return
  const css = getComputedStyle(el.value)
  const color = (name: string) => css.getPropertyValue('--' + name).trim()
  const textStyle = { color: color('ink') }
  chart.setOption(
    {
      animation: false,
      color: ['accent', 'blue', 'amber'].map(color),
      legend: { textStyle, bottom: 0, type: 'scroll' },
      tooltip: { trigger: 'axis', renderMode: 'richText', confine: true },
      grid: { left: 10, right: 20, top: 20, bottom: 50, containLabel: true },
      xAxis: {
        type: 'category',
        data: props.labels,
        axisLabel: { ...textStyle, hideOverlap: true },
      },
      yAxis: {
        type: 'value',
        axisLabel: textStyle,
        splitLine: { lineStyle: { color: color('edge') } },
      },
      series: props.series.map((s) => ({
        ...s,
        type: props.hours ? 'bar' : 'line',
        showSymbol: props.labels.length < 35,
        barMaxWidth: 24,
      })),
    },
    true,
  )
}
onMounted(() => {
  chart = init(el.value!, undefined, { renderer: 'svg' })
  observer = new ResizeObserver(() => chart?.resize())
  observer.observe(el.value!)
  draw()
})
watch(() => [theme.value, props.series], draw, { flush: 'post' })
onBeforeUnmount(() => {
  observer?.disconnect()
  chart?.dispose()
  chart = undefined
})
</script>
<template><div ref="el" class="chart" aria-hidden="true" /></template>
<style scoped>
.chart {
  width: 100%;
  height: 280px;
}
</style>
