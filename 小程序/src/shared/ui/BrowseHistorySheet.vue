<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import {
  BROWSE_HISTORY_KIND_LABELS,
  clearBrowseHistory,
  groupBrowseHistory,
  readBrowseHistory,
  type BrowseHistoryItem,
} from '@/shared/platform/browse-history'
import LineIcon from './LineIcon.vue'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ close: []; select: [url: string] }>()

const items = ref<BrowseHistoryItem[]>([])
const groups = computed(() => groupBrowseHistory(items.value))

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) items.value = readBrowseHistory()
  },
  { immediate: true },
)

function pick(item: BrowseHistoryItem): void {
  emit('select', item.url)
}

function confirmClear(): void {
  if (!items.value.length) return
  uni.showModal({
    title: '清空浏览足迹',
    content: '清空后无法恢复，确定清空吗？',
    confirmText: '清空',
    cancelText: '取消',
    success: (res) => {
      if (res.confirm) {
        clearBrowseHistory()
        items.value = []
        uni.showToast({ title: '已清空浏览足迹', icon: 'none' })
      }
    },
  })
}
</script>

<template>
  <view v-if="open" class="history__mask" data-testid="browse-history-sheet" @click.self="emit('close')">
    <view class="history" role="dialog" aria-modal="true" aria-label="浏览足迹">
      <view class="history__head">
        <text class="history__title">浏览足迹</text>
        <view class="history__head-actions">
          <button
            v-if="items.length"
            class="history__clear"
            data-testid="browse-history-clear"
            @click="confirmClear"
          >
            清空
          </button>
          <button class="history__close" aria-label="关闭" @click="emit('close')">
            <LineIcon name="close" :size="20" color="#536178" :stroke-width="2" />
          </button>
        </view>
      </view>

      <scroll-view class="history__scroll" scroll-y>
        <view v-if="!items.length" class="history__empty" data-testid="browse-history-empty">
          <LineIcon name="clock" :size="36" color="#c9d3e1" />
          <text class="history__empty-text">还没有浏览记录</text>
        </view>
        <view v-else class="history__body">
          <view v-for="group in groups" :key="group.label" class="history__group">
            <text class="history__group-label">{{ group.label }}</text>
            <button
              v-for="item in group.items"
              :key="item.key"
              class="history__row"
              :data-testid="`browse-history-item-${item.key}`"
              @click="pick(item)"
            >
              <image
                v-if="item.imageUrl"
                class="history__thumb"
                :src="item.imageUrl"
                mode="aspectFill"
                lazy-load
              />
              <view v-else class="history__thumb history__thumb--blank">
                <text class="history__thumb-text">{{ BROWSE_HISTORY_KIND_LABELS[item.kind].slice(0, 1) }}</text>
              </view>
              <view class="history__copy">
                <text class="history__row-title">{{ item.title }}</text>
                <view class="history__meta">
                  <text class="history__badge">{{ BROWSE_HISTORY_KIND_LABELS[item.kind] }}</text>
                  <text v-if="item.subtitle" class="history__sub">{{ item.subtitle }}</text>
                </view>
              </view>
              <LineIcon name="chevronRight" :size="16" color="#91a0b4" />
            </button>
          </view>
        </view>
      </scroll-view>
    </view>
  </view>
</template>

<style scoped>
.history__mask {
  position: fixed;
  z-index: 200;
  inset: 0;
  background: rgba(0, 0, 0, 0.45);
}

.history {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  display: flex;
  height: min(74vh, 640px);
  flex-direction: column;
  padding-bottom: env(safe-area-inset-bottom);
  border-radius: 20px 20px 0 0;
  color: #202c42;
  background: #f5f7fc;
  box-sizing: border-box;
}

.history__head {
  display: flex;
  padding: 14px 16px 10px;
  align-items: center;
  justify-content: space-between;
  border-radius: 20px 20px 0 0;
  background: #ffffff;
}

.history__title {
  font-size: 17px;
  font-weight: 700;
}

.history__head-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.history__clear,
.history__close,
.history__row {
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  font-family: inherit;
  line-height: normal;
  text-align: left;
}

.history__clear::after,
.history__close::after,
.history__row::after {
  border: 0;
}

.history__clear {
  padding: 6px 10px;
  color: #627187;
  font-size: 13px;
}

.history__close {
  display: flex;
  width: 36px;
  height: 36px;
  align-items: center;
  justify-content: center;
}

.history__scroll {
  min-height: 0;
  flex: 1;
}

.history__empty {
  display: flex;
  padding: 64px 24px;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  color: #738096;
}

.history__empty-text {
  font-size: 14px;
}

.history__body {
  display: flex;
  padding: 12px 14px 24px;
  flex-direction: column;
  gap: 14px;
}

.history__group {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.history__group-label {
  padding-left: 2px;
  color: #627187;
  font-size: 12px;
  font-weight: 600;
}

.history__row {
  display: flex;
  padding: 10px;
  align-items: center;
  gap: 10px;
  border-radius: 12px;
  background: #ffffff;
}

.history__thumb {
  width: 56px;
  height: 56px;
  flex: none;
  border-radius: 8px;
  background: #eef2f8;
}

.history__thumb--blank {
  display: flex;
  align-items: center;
  justify-content: center;
  color: #627187;
}

.history__thumb-text {
  font-size: 18px;
  font-weight: 700;
}

.history__copy {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 5px;
}

.history__row-title {
  display: -webkit-box;
  overflow: hidden;
  color: #202c42;
  font-size: 14px;
  font-weight: 600;
  line-height: 20px;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.history__meta {
  display: flex;
  align-items: center;
  gap: 6px;
}

.history__badge {
  padding: 1px 6px;
  border-radius: 4px;
  color: #ba470b;
  background: #fff0e3;
  font-size: 11px;
  line-height: 16px;
  white-space: nowrap;
}

.history__sub {
  overflow: hidden;
  color: #738096;
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
