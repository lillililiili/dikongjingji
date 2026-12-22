<script setup lang="ts">
import { ArrowRight, Refresh, Service } from '@element-plus/icons-vue'
import { computed } from 'vue'
import { useRouter } from 'vue-router'

import { useSessionStore } from '@/core/auth/session'
import PageSection from '@/core/ui/PageSection.vue'
import {
  useInjectedPendingNotices,
  usePendingNotices,
} from '@/features/ops-notices/pending-notices'
import { useDeskNotice } from '@/features/support-desk/desk-unread-notice'

const session = useSessionStore()
const router = useRouter()
const desk = useDeskNotice()
const notices = useInjectedPendingNotices() ?? usePendingNotices(() => session.roles)
const { allItems, total, counts, loading, failed, refresh } = notices

interface TodoCard {
  key: string
  label: string
  count: number
  to: string
}

const cards = computed<TodoCard[]>(() => {
  const unread = desk?.unreadCount.value ?? 0
  const chatTo = (desk?.target?.path ?? '/workbench/conversations') + (unread > 0 ? '?queue=UNREAD' : '')
  const chatCard: TodoCard = {
    key: 'conversations',
    label: '客户咨询未读',
    count: unread,
    to: chatTo,
  }
  const businessCards: TodoCard[] = allItems.value.map(item => ({
    key: item.key,
    label: item.label,
    count: item.count,
    to: item.to,
  }))
  const all = [chatCard, ...businessCards]
  // 有待办的优先排在最前面，方便登录第一眼聚焦处理；同为有待办或同为 0 时保持稳定业务顺序。
  return [
    ...all.filter(item => item.count > 0),
    ...all.filter(item => item.count === 0),
  ]
})

const totalPending = computed(() => (desk?.unreadCount.value ?? 0) + total.value)

function refreshAll(): void {
  desk?.refresh()
  void refresh()
}

function open(to: string): void {
  void router.push(to)
}
</script>

<template>
  <PageSection
    title="待处理事项"
    description="实时汇总本机构需立即处理的订单、售后、询价、履约及未读咨询，点击卡片直达对应筛选列表。"
    data-testid="provider-todo-board"
  >
    <template #actions>
      <div class="todo-board__actions">
        <el-tag
          v-if="counts"
          :type="totalPending > 0 ? 'danger' : 'success'"
          effect="light"
          data-testid="provider-todo-total"
        >
          {{ totalPending > 0 ? `待处理 ${totalPending} 项` : '当前暂无待办' }}
        </el-tag>
        <el-button size="small" :icon="Refresh" :loading="loading" @click="refreshAll">
          刷新
        </el-button>
      </div>
    </template>

    <el-alert
      v-if="failed"
      type="warning"
      show-icon
      :closable="false"
      class="todo-board__alert"
      :title="counts ? '待办数量刷新失败，当前展示最近一次获取的结果' : '暂时无法获取待办数量，请点击右上角刷新重试'"
    />

    <div class="todo-grid">
      <button
        v-for="item in cards"
        :key="item.key"
        type="button"
        :class="['todo-card', { 'todo-card--active': item.count > 0 }]"
        :data-testid="`provider-todo-${item.key}`"
        @click="open(item.to)"
      >
        <div class="todo-card__top">
          <span class="todo-card__label">
            <el-icon v-if="item.key === 'conversations'" class="todo-card__chat-icon"><Service /></el-icon>
            {{ item.label }}
          </span>
          <el-icon class="todo-card__arrow"><ArrowRight /></el-icon>
        </div>
        <strong class="todo-card__count">{{ item.count > 99 ? '99+' : item.count }}</strong>
      </button>
    </div>
  </PageSection>
</template>

<style scoped>
.todo-board__actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.todo-board__alert {
  margin-bottom: 12px;
}

.todo-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(185px, 1fr));
  gap: 10px;
}

.todo-card {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 8px;
  padding: 12px 14px;
  border: 1px solid var(--admin-border);
  border-radius: 6px;
  background: #fafafa;
  color: var(--admin-text-secondary);
  text-align: left;
  font: inherit;
  cursor: pointer;
  transition: border-color 0.15s ease, background-color 0.15s ease, box-shadow 0.15s ease;
}

.todo-card:hover {
  border-color: var(--el-color-primary-light-5);
  background: #ffffff;
}

.todo-card--active {
  border-color: #ffccc7;
  background: #fff8f6;
  color: var(--admin-heading);
}

.todo-card--active:hover {
  border-color: #ff7875;
  background: #fff2f0;
  box-shadow: 0 2px 8px rgba(245, 34, 45, 0.08);
}

.todo-card__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  width: 100%;
}

.todo-card__label {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 13px;
  font-weight: 500;
  line-height: 1.35;
}

.todo-card__chat-icon {
  color: #087c63;
}

.todo-card__arrow {
  font-size: 12px;
  color: #8c8c8c;
  flex-shrink: 0;
}

.todo-card__count {
  font-size: 22px;
  font-weight: 700;
  line-height: 1.15;
  font-variant-numeric: tabular-nums;
  color: #bfbfbf;
}

.todo-card--active .todo-card__count {
  color: #cf1322;
}
</style>
