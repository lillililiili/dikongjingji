<script setup lang="ts">
import { computed } from 'vue'
import { stageLabel, timeline } from '../../application/logistics-view'
import { formatTradeTime } from '../../application/order-view'
import type { OrderLogistics } from '../../domain/logistics'

const props = defineProps<{ detail: OrderLogistics }>()
const rows = computed(() => timeline(props.detail).map(event => {
  const [date, time] = formatTradeTime(event.occurredAt).split(' ')
  return { ...event, date, time, title: stageLabel(event.stage) }
}))
</script>

<template>
  <view class="timeline" data-testid="logistics-timeline">
    <view v-for="row in rows" :key="row.id" class="scan">
      <view class="when"><text>{{ row.time }}</text><text class="date">{{ row.date }}</text></view>
      <view class="rail"><view class="dot" /></view>
      <view class="what">
        <text class="stage">{{ row.title }}</text>
        <text class="note">{{ row.description }}</text>
      </view>
    </view>
  </view>
</template>

<style scoped>
.timeline { padding: 12px 0 4px; }
.scan { display: flex; font-size: 15px; line-height: 22px; }
.when, .what { display: flex; flex-direction: column; gap: 3px; }
.when { width: 46px; flex: none; text-align: right; font-variant-numeric: tabular-nums; }
.date { font-size: 13px; color: #627188; }
.rail { position: relative; width: 36px; flex: none; display: flex; justify-content: center; }
.scan:not(:last-child) .rail::before {
  content: ''; position: absolute; top: 11px; bottom: -11px; width: 1px; background: #d9e2eb;
}
.dot { position: relative; margin-top: 7px; width: 9px; height: 9px; border-radius: 50%; background: #bccadb; }
.what { min-width: 0; flex: 1; padding-bottom: 24px; word-break: break-all; }
.scan:last-child .what { padding-bottom: 10px; }
.stage { font-weight: 700; }
.note { font-size: 14px; color: #536178; line-height: 21px; }
.scan:first-child .stage { color: #007a58; }
.scan:first-child .note { color: #202c42; }
.scan:first-child .dot { background: #008460; box-shadow: 0 0 0 5px #e1f3ed; }
</style>
