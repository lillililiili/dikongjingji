<script setup lang="ts">
import {
  Aim,
  ArrowRight,
  Bell,
  Box,
  ChatLineSquare,
  Finished,
  OfficeBuilding,
  PriceTag,
  Reading,
  Refresh,
  RefreshLeft,
  Service,
  Shop,
  Suitcase,
  Tickets,
  Van,
  VideoCamera,
  Warning,
} from '@element-plus/icons-vue'
import { computed, ref, type Component } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import type { DeskNoticeContext } from '@/features/support-desk/desk-unread-notice'

import {
  usePendingNotices,
  type PendingNoticeKey,
  type PendingNoticesContext,
} from './pending-notices'

const props = defineProps<{
  roles: readonly string[]
  desk: DeskNoticeContext
  notices?: PendingNoticesContext
}>()
const emit = defineEmits<{ refreshPage: [] }>()
const router = useRouter()
const route = useRoute()
const open = ref(false)
const bell = ref<HTMLButtonElement>()

const state = props.notices ?? usePendingNotices(() => props.roles)
const { rows, total, loading, failed, counts, circleUnavailable, refresh } = state
const platform = computed(() => props.desk.target?.side === 'platform')
const unread = computed(() => props.desk.unreadCount.value)
const sum = computed(() => unread.value + total.value)

const inboxLabel = computed(() => {
  if (!platform.value) return '客户咨询未读'
  return props.desk.target?.scope === 'MINE' ? '我的接待未读' : '客服未读消息'
})

const label = computed(() => {
  const prefix = platform.value ? '消息与待办，客服未读 ' : '消息与待办，客户咨询未读 '
  const inbox = prefix + unread.value + ' 条，'
  if (failed.value) return inbox + (counts.value ? '待办刷新失败，上次有 ' + total.value + ' 项' : '暂时无法获取待办')
  return inbox + (counts.value ? '待办 ' + total.value + ' 项' : '待办获取中')
})

const icons: Record<PendingNoticeKey, Component> = {
  knowledgeReviews: Reading,
  circleReviews: ChatLineSquare,
  circleReports: Warning,
  videoReviews: VideoCamera,
  qualificationReviews: OfficeBuilding,
  merchantProfileReviews: Shop,
  providerProfileReviews: Suitcase,
  pendingFeedback: ChatLineSquare,
  refundFailedOrders: Warning,
  mallOrdersToShip: Box,
  mallOrdersToPickup: Shop,
  aftersalesPendingReview: RefreshLeft,
  aftersalesReturnShipped: RefreshLeft,
  mallInquiriesToQuote: PriceTag,
  rentalOrdersToHandover: Van,
  rentalPickupRequests: Van,
  rentalUpcoming: Van,
  rentalCollectToday: Van,
  rentalStoreToday: Van,
  rentalOverdue: Van,
  rentalInquiriesToQuote: Tickets,
  inspectionAwaitingPlan: Aim,
  inspectionInProgressTodo: Aim,
  serviceOrdersAwaitingPlan: Finished,
  serviceOrdersAwaitingStart: Finished,
  serviceOrdersRework: Warning,
  demandsToQuote: PriceTag,
}

const warningKeys = new Set<PendingNoticeKey>([
  'circleReports',
  'refundFailedOrders',
  'aftersalesPendingReview',
  'rentalOverdue',
  'rentalPickupRequests',
  'serviceOrdersRework',
])

function refreshAll() {
  props.desk.refresh()
  void refresh()
}

function close() {
  open.value = false
  bell.value?.focus()
}

function go(to: string) {
  close()
  if (route.fullPath === router.resolve(to).fullPath) emit('refreshPage')
  else void router.push(to)
}

function showInbox() {
  const target = props.desk.target
  if (!target) return
  if (target.side === 'provider') {
    go(target.path + (unread.value ? '?queue=UNREAD' : ''))
    return
  }
  go(target.path + '?scope=' + target.scope + (unread.value ? '&queue=UNREAD' : ''))
}
</script>

<template>
  <button
    v-if="desk.target" ref="bell" type="button" class="notice-bell" data-testid="header-message-bell"
    :title="label" :aria-label="label" :aria-expanded="open"
    @keydown.esc="close"
  >
    <el-icon :size="17"><Bell /></el-icon>
    <span v-if="sum" class="notice-badge" data-testid="header-message-badge">{{ sum > 99 ? '99+' : sum }}</span>
    <span v-else-if="failed" class="notice-badge unavailable" aria-hidden="true">!</span>
  </button>
  <el-popover
    v-if="desk.target" v-model:visible="open" :virtual-ref="bell" virtual-triggering
    placement="bottom-end" trigger="click" :hide-after="0" :persistent="false"
    width="min(348px, calc(100vw - 20px))" :popper-style="{ padding: 0, borderRadius: '10px' }"
    :popper-options="{ modifiers: [{ name: 'preventOverflow', options: { padding: 10 } }] }"
    @show="refreshAll"
  >
    <section class="notice-panel" data-testid="ops-notice-panel" aria-label="消息与待办" @keydown.esc="close">
      <header>
        <strong>消息与待办</strong>
        <el-button text size="small" :icon="Refresh" :loading="loading" @click="refreshAll">刷新</el-button>
      </header>
      <div class="notice-list">
        <button type="button" class="notice-row" data-testid="ops-notice-conversations" @click="showInbox">
          <el-icon class="notice-icon inbox"><Service /></el-icon>
          <span>{{ inboxLabel }}</span>
          <span class="notice-count" :class="{ muted: !unread }">{{ unread }}</span>
          <el-icon class="arrow"><ArrowRight /></el-icon>
        </button>
        <div class="notice-heading">业务待办</div>
        <div v-if="failed" role="alert" class="notice-failed">
          {{ counts ? '刷新失败，暂时显示上次的待办数量' : '暂时无法获取待办' }}
          <el-button link type="primary" :disabled="loading" @click="refresh">重试</el-button>
        </div>
        <button
          v-for="row in rows" :key="row.key" :data-testid="'ops-notice-' + row.key"
          type="button" class="notice-row" @click="go(row.to)"
        >
          <el-icon class="notice-icon" :class="{ warning: warningKeys.has(row.key) }">
            <component :is="icons[row.key]" />
          </el-icon>
          <span>{{ row.label }}</span>
          <span class="notice-count">{{ row.count }}</span>
          <el-icon class="arrow"><ArrowRight /></el-icon>
        </button>
        <div v-if="circleUnavailable" class="notice-failed" role="status">暂时无法获取飞行圈待办</div>
        <div v-if="!rows.length && !failed && !circleUnavailable" class="notice-empty" role="status">
          {{ counts ? '暂无待办' : '正在获取待办…' }}
        </div>
      </div>
    </section>
  </el-popover>
</template>

<style scoped>
.notice-bell {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  position: relative;
  margin-right: 2px;
  width: 32px;
  height: 32px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: #595959;
  cursor: pointer;
}
.notice-bell:hover, .notice-bell[aria-expanded=true] {
  background: var(--el-color-primary-light-9);
  color: var(--el-color-primary);
}
.notice-badge {
  position: absolute;
  top: 0;
  left: 52%;
  min-width: 16px;
  padding: 0 4px;
  border-radius: 10px;
  background: #f5222d;
  color: white;
  font: 700 11px/16px var(--el-font-family);
  font-variant-numeric: tabular-nums;
  box-shadow: 0 0 0 1.5px white;
  box-sizing: border-box;
  pointer-events: none;
}
.notice-badge.unavailable { background: #a45b16; }
.notice-panel { color: var(--el-text-color-primary); }
.notice-panel header, .notice-row, .notice-failed {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.notice-panel header {
  padding: 12px 10px 12px 18px;
  border-bottom: 1px solid var(--el-border-color-lighter);
  font-size: 15px;
}
.notice-list {
  max-height: min(468px, calc(100vh - 132px));
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 6px 8px 10px;
}
.notice-row {
  width: 100%;
  padding: 9px 10px;
  gap: 10px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  font: inherit;
  color: inherit;
  cursor: pointer;
}
.notice-row:hover, .notice-row:focus-visible { background: var(--el-fill-color-light); }
.notice-row:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: -2px; }
.notice-row .notice-icon {
  width: 28px;
  height: 28px;
  border-radius: 7px;
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
  font-size: 16px;
}
.notice-row .inbox { color: #087c63; background: #e6f6f0; }
.notice-row .warning { color: #b55912; background: #fff4e6; }
.notice-count {
  margin-left: auto;
  color: #cc2531;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.notice-count.muted, .arrow, .notice-empty { color: var(--el-text-color-secondary); }
.arrow { font-size: 12px; }
.notice-heading {
  margin: 4px 10px 0;
  border-top: 1px solid var(--el-border-color-lighter);
  padding: 12px 0 4px;
  font-size: 12px;
  color: var(--el-text-color-regular);
}
.notice-empty { text-align: center; padding: 18px 0 24px; }
.notice-failed { padding: 8px 10px; font-size: 13px; color: #995317; }
</style>
