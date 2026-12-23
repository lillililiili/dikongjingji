<script setup lang="ts">
/**
 * 每日趋势一次画一条线，悬停时可同时查看当天的用户、服务商、商家和交易数据。
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

import { formatBigMoney, formatCount, niceCeiling, type Dashboard } from './dashboard-api'

const props = defineProps<{
  daily: Dashboard['daily']
}>()

const METRICS = [
  { key: 'newCustomers', label: '新增用户' },
  { key: 'newServiceProviders', label: '新增服务商' },
  { key: 'newMerchants', label: '新增商家' },
  { key: 'netPaidMinor', label: '净成交额' },
  { key: 'paidOrders', label: '付款订单' },
] as const
type Metric = (typeof METRICS)[number]['key']

const metric = ref<Metric>('newCustomers')
const host = ref<HTMLElement | null>(null)
const width = ref(720)
const height = 225
const padding = { top: 20, right: 24, bottom: 32 }
const hover = ref<number | null>(null)
let observer: ResizeObserver | null = null

onMounted(() => {
  if (!host.value) return
  width.value = host.value.clientWidth || 720
  if (typeof ResizeObserver === 'undefined') return
  observer = new ResizeObserver(([entry]) => {
    if (entry) width.value = Math.max(1, Math.round(entry.contentRect.width))
  })
  observer.observe(host.value)
})

onBeforeUnmount(() => observer?.disconnect())

function format(value: number, key: Metric = metric.value): string {
  return key === 'netPaidMinor' ? formatBigMoney(value) : formatCount(value)
}

const selectedLabel = computed(() => METRICS.find((item) => item.key === metric.value)!.label)
const values = computed(() => props.daily.map((day) => day[metric.value]))
// 人数、机构数和订单数的最小刻度为 1，金额按整元标注。低量时减少刻度，避免重复或小数。
const scale = computed(() => {
  const maximum = Math.max(0, ...values.value)
  const unit = metric.value === 'netPaidMinor' ? 100 : 1
  const step = Math.ceil(niceCeiling(maximum / unit / 5)) * unit
  const intervals = Math.max(1, Math.ceil(maximum / step))
  return { step, intervals, top: step * intervals }
})
const left = computed(() => Math.max(28, format(scale.value.top).length * 8 + 12))
const plotWidth = computed(() => Math.max(1, width.value - left.value - padding.right))
const plotHeight = height - padding.top - padding.bottom

function x(index: number): number {
  const count = props.daily.length
  return left.value + (count <= 1 ? plotWidth.value / 2 : (index / (count - 1)) * plotWidth.value)
}

function y(value: number): number {
  return padding.top + plotHeight - (value / scale.value.top) * plotHeight
}

const linePath = computed(() =>
  values.value.map((value, index) => `${index === 0 ? 'M' : 'L'}${x(index).toFixed(1)},${y(value).toFixed(1)}`).join(' '),
)

const areaPath = computed(() => {
  if (values.value.length === 0) return ''
  const baseline = padding.top + plotHeight
  return `${linePath.value} L${x(values.value.length - 1).toFixed(1)},${baseline} L${x(0).toFixed(1)},${baseline} Z`
})

const ticks = computed(() =>
  Array.from({ length: scale.value.intervals + 1 }, (_, index) => {
    const value = scale.value.step * index
    return { value, y: y(value) }
  }),
)

/** 只标记有实际数据的峰值。横轴按可用宽度等距选日期，两端始终保留。 */
const peak = computed(() => {
  const max = Math.max(0, ...values.value)
  const index = values.value.lastIndexOf(max)
  if (!max || index < 0) return null
  return { x: x(index), y: y(max), date: props.daily[index]!.date, value: format(max) }
})

const dateLabels = computed(() => {
  const count = props.daily.length
  if (!count) return []
  const size = Math.min(count, 7, 1 + Math.floor(plotWidth.value / 72))
  return Array.from({ length: size }, (_, position) => {
    const index = Math.round(position * (count - 1) / Math.max(1, size - 1))
    return { x: x(index), text: props.daily[index]!.date.slice(5) }
  })
})

function onPointer(event: PointerEvent): void {
  const svg = event.currentTarget as SVGSVGElement
  const box = svg.getBoundingClientRect()
  const offset = ((event.clientX - box.left) / box.width) * width.value
  const count = props.daily.length
  if (count === 0) return
  const ratio = (offset - left.value) / plotWidth.value
  hover.value = Math.min(count - 1, Math.max(0, Math.round(ratio * (count - 1))))
}

const hovered = computed(() => (hover.value === null ? null : (props.daily[hover.value] ?? null)))
const tooltipLeft = computed(() => {
  if (hover.value === null) return 0
  const position = x(hover.value)
  const margin = Math.min(96, width.value / 2)
  return Math.min(Math.max(position, margin), width.value - margin)
})
</script>

<template>
  <div class="trend">
    <div class="trend__head">
      <slot />
      <el-radio-group v-model="metric" size="small" aria-label="每日趋势指标" data-testid="trend-metric">
        <el-radio-button v-for="item in METRICS" :key="item.key" :value="item.key">{{ item.label }}</el-radio-button>
      </el-radio-group>
    </div>
    <div class="trend__legend">
      <span>{{ selectedLabel }}</span>
      <span v-if="peak">单日最高 <b>{{ peak.value }}</b> · {{ peak.date.slice(5) }}</span>
    </div>
    <div ref="host" class="trend__plot">
      <svg
        :viewBox="`0 0 ${width} ${height}`"
        :width="width"
        :height="height"
        role="img"
        :aria-label="`每日${selectedLabel}`"
        @pointermove="onPointer"
        @pointerleave="hover = null"
      >
        <defs>
          <linearGradient id="trend-area-gradient" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="var(--el-color-primary)" stop-opacity="0.24" />
            <stop offset="100%" stop-color="var(--el-color-primary)" stop-opacity="0.01" />
          </linearGradient>
        </defs>
        <g class="trend__grid">
          <template v-for="tick in ticks" :key="tick.value">
            <line :x1="left" :x2="width - padding.right" :y1="tick.y" :y2="tick.y" />
            <text :x="left - 8" :y="tick.y + 4" text-anchor="end">{{ format(tick.value) }}</text>
          </template>
        </g>
        <path class="trend__area" :d="areaPath" />
        <path class="trend__line" :d="linePath" />
        <g v-if="peak && !hovered" aria-hidden="true">
          <circle class="trend__halo" :cx="peak.x" :cy="peak.y" r="9" />
          <circle class="trend__dot" :cx="peak.x" :cy="peak.y" r="4.5" />
        </g>
        <g class="trend__axis">
          <text v-for="label in dateLabels" :key="label.text" :x="label.x" :y="height - 8" text-anchor="middle">
            {{ label.text }}
          </text>
        </g>
        <template v-if="hover !== null && hovered">
          <line class="trend__cross" :x1="x(hover)" :x2="x(hover)" :y1="padding.top" :y2="padding.top + plotHeight" />
          <circle class="trend__halo" :cx="x(hover)" :cy="y(hovered[metric])" r="9" />
          <circle class="trend__dot" :cx="x(hover)" :cy="y(hovered[metric])" r="5" />
        </template>
      </svg>
      <div v-if="hovered" class="trend__tooltip" :style="{ left: `${tooltipLeft}px` }" data-testid="trend-tooltip">
        <strong>{{ hovered.date }}</strong>
        <span v-for="item in METRICS" :key="item.key">{{ item.label }} {{ format(hovered[item.key], item.key) }}</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.trend__head,
.trend__legend {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}

.trend__legend {
  color: var(--board-muted);
  font-size: 12px;
  margin: 16px 0 3px;
}

.trend__legend span:first-child::before {
  display: inline-block;
  width: 14px;
  height: 3px;
  margin-right: 7px;
  border-radius: 2px;
  background: var(--el-color-primary);
  content: '';
  vertical-align: middle;
}

.trend__legend b { color: var(--board-ink); font-variant-numeric: tabular-nums; }
.trend__head :deep(.el-radio-group) {
  flex-wrap: wrap;
  padding: 3px;
  gap: 2px;
  background: #f2f5fa;
  border-radius: 8px;
}

.trend__head :deep(.el-radio-button .el-radio-button__inner) {
  outline: none;
  box-shadow: none;
  border-radius: 6px;
  padding: 7px 10px;
  background: transparent;
  color: #526781;
}

.trend__head :deep(.el-radio-button.is-active .el-radio-button__inner) {
  background: #fff;
  color: var(--board-blue);
  font-weight: 600;
  box-shadow: 0 1px 4px #1738611a;
}

.trend__head :deep(.el-radio-button:hover .el-radio-button__inner) { color: var(--board-blue); }
.trend__head :deep(.el-radio-button:has(input:focus-visible) .el-radio-button__inner) {
  outline: 2px solid var(--board-blue);
}

@container (max-width: 385px) {
  .trend__head :deep(.el-radio-group) {
    width: 100%;
    display: grid;
    grid-template-columns: 1fr 1.15fr 1fr;
  }
  .trend__head :deep(.el-radio-button .el-radio-button__inner) { width: 100%; padding-inline: 2px; }
}

.trend__plot {
  position: relative;
  width: 100%;
}

.trend__plot svg {
  display: block;
  max-width: 100%;
  touch-action: pan-y;
}

.trend__grid line {
  stroke: #e8eef6;
  stroke-width: 1;
  stroke-dasharray: 3 3;
}

.trend__grid text,
.trend__axis text {
  fill: var(--admin-text-secondary);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

.trend__area {
  fill: url(#trend-area-gradient);
}

.trend__line {
  fill: none;
  stroke: var(--el-color-primary);
  stroke-width: 2.5;
  stroke-linejoin: round;
  stroke-linecap: round;
}

.trend__cross {
  stroke: #94a3b8;
  stroke-width: 1;
  stroke-dasharray: 4 3;
}

.trend__halo {
  fill: var(--el-color-primary);
  opacity: 0.18;
}

.trend__dot {
  fill: var(--el-color-primary);
  stroke: #fff;
  stroke-width: 2.5;
}

.trend__tooltip {
  position: absolute;
  box-sizing: border-box;
  width: max-content;
  max-width: min(192px, 100%);
  top: 4px;
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 8px 10px;
  border: 1px solid var(--admin-border);
  border-radius: 8px;
  background: #ffffff;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.12);
  font-size: 12px;
  color: var(--admin-text);
  pointer-events: none;
  overflow-wrap: anywhere;
}

.trend__tooltip strong {
  color: #1f2329;
  margin-bottom: 1px;
}
</style>
