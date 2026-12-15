<script setup lang="ts">
import {
  Aim,
  Bell,
  ChatDotRound,
  Expand,
  Fold,
  FullScreen,
  Goods,
  HomeFilled,
  OfficeBuilding,
  Operation,
  Reading,
  School,
  Search,
  Setting,
  Shop,
  SwitchButton,
  Tickets,
} from '@element-plus/icons-vue'
import { computed, onBeforeUnmount, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { roleLabel } from '@/core/auth/roles'
import { useSessionStore } from '@/core/auth/session'
import { useLayoutStore } from '@/core/layout/layout-store'
import { buildBreadcrumbs, buildMenu, matchMenuEntry, type MenuGroupKey } from '@/core/navigation/module'
import { confirmAction } from '@/core/ui/feedback'
import { useNarrowScreen } from '@/core/ui/use-narrow-screen'
import { provideDeskNotice } from '@/features/support-desk/desk-unread-notice'
import { provideReception } from '@/features/support-desk/reception-presence'
import { ADMIN_MODULES } from '@/modules'

import MenuSearchDialog from './components/MenuSearchDialog.vue'
import TagsView from './components/TagsView.vue'
import ThemeSettingsDrawer from './components/ThemeSettingsDrawer.vue'

/**
 * 标准企业级中后台主框架（若依 RuoYi-Vue3 / Ant Design Pro 经典布局）：
 * 左侧 #001529 深藏青可折叠菜单树 + 48px 白色顶栏 + 34px 矩形页签栏 + 紧凑灰底内容区。
 */
const session = useSessionStore()
provideReception(() => session.roles)
const layout = useLayoutStore()
const route = useRoute()
const router = useRouter()
const deskNotice = provideDeskNotice(() => session.roles, () => route.path)

const bellTooltip = computed(() => {
  if (!deskNotice.target) return '暂无未读消息'
  if (deskNotice.unreadCount.value > 0) {
    return `${deskNotice.target.label}：有 ${deskNotice.unreadCount.value} 条未读消息，点击查看`
  }
  return `${deskNotice.target.label}（暂无未读消息）`
})

function openMessages(): void {
  if (deskNotice.target && route.path !== deskNotice.target.path) {
    void router.push(deskNotice.target.path)
  }
}

const narrow = useNarrowScreen()
const sidebarCollapsed = computed(() => narrow.value || layout.sidebarCollapsed)

const groups = computed(() => buildMenu(ADMIN_MODULES, session.roles))
const matchedMenu = computed(() => matchMenuEntry(groups.value, route.path))
const openGroupKeys = computed(() => {
  const first = groups.value[0]?.key
  const current = matchedMenu.value?.group.key
  return Array.from(new Set([first, current].filter((key): key is MenuGroupKey => Boolean(key))))
})

const GROUP_ICONS: Record<MenuGroupKey, unknown> = {
  OPS_ORDER_USER: Tickets,
  OPS_MALL: Goods,
  OPS_SERVICE: Aim,
  OPS_VENUE: School,
  OPS_CONTENT: Reading,
  OPS_MERCHANT: Shop,
  OPS_SYSTEM: Setting,
  WB_MALL: Goods,
  WB_SERVICE: Aim,
  WB_ENGAGE: ChatDotRound,
  WB_PROFILE: OfficeBuilding,
}

const active = computed(() => matchedMenu.value?.item.path ?? route.path)

const breadcrumbs = computed(() =>
  buildBreadcrumbs(
    groups.value,
    route.path,
    typeof route.meta.title === 'string' ? route.meta.title : undefined,
  ),
)

const userInitial = computed(() => {
  const name = session.account?.displayName?.trim()
  return name ? name.slice(0, 1).toUpperCase() : 'U'
})

watch(
  () => session.account
    ? `${session.account.displayName}|${session.account.organizationName ?? ''}|${session.account.roles.join(',')}`
    : '',
  (nextKey, prevKey) => {
    if (prevKey && nextKey && nextKey !== prevKey) {
      layout.closeAllTabs()
    }
  },
)

watch(
  () => route.fullPath,
  () => {
    layout.visitRoute(route)
  },
  { immediate: true },
)

function toggleFullscreen(): void {
  if (typeof document === 'undefined') return
  if (!document.fullscreenElement) {
    void document.documentElement.requestFullscreen?.()
  } else {
    void document.exitFullscreen?.()
  }
}

function handleGlobalKeydown(event: KeyboardEvent): void {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault()
    layout.searchOpen = !layout.searchOpen
  }
}

onMounted(() => {
  window.addEventListener('keydown', handleGlobalKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleGlobalKeydown)
})

async function logout(): Promise<void> {
  if (!(await confirmAction({ title: '退出登录', message: '确定退出运营端？', confirmText: '退出' }))) return
  layout.closeAllTabs()
  session.logout()
  await router.replace('/login')
}
</script>

<template>
  <el-container :class="['layout', `layout--${layout.sidebarTheme}`, { 'is-collapsed': sidebarCollapsed }]">
    <el-aside class="layout__aside" :width="sidebarCollapsed ? '64px' : '216px'">
      <router-link to="/" class="layout__brand" :title="sidebarCollapsed ? '智享运营与工作台' : undefined">
        <span class="layout__logo" aria-hidden="true">
          <svg viewBox="0 0 28 28" fill="none">
            <rect width="28" height="28" rx="6" fill="var(--el-color-primary)" />
            <circle cx="14" cy="6.2" r="1.4" fill="#ffffff" />
            <path d="M14 7.4V9.5" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round" />
            <rect x="7.5" y="9.5" width="13" height="11" rx="3.2" stroke="#ffffff" stroke-width="1.8" />
            <circle cx="11.5" cy="14.2" r="1.3" fill="#ffffff" />
            <circle cx="16.5" cy="14.2" r="1.3" fill="#ffffff" />
            <path d="M11.5 17.6H16.5" stroke="#ffffff" stroke-width="1.6" stroke-linecap="round" />
          </svg>
        </span>
        <span v-show="!sidebarCollapsed" class="layout__brand-title">智享运营与工作台</span>
      </router-link>

      <div class="layout__menu-wrap">
        <el-menu
          :default-active="active"
          :default-openeds="openGroupKeys"
          :collapse="sidebarCollapsed"
          :collapse-transition="false"
          router
          class="layout__menu"
        >
          <el-menu-item index="/" aria-label="首页">
            <el-icon><HomeFilled /></el-icon>
            <template #title><span>首页</span></template>
          </el-menu-item>

          <el-sub-menu v-for="group in groups" :key="group.key" :index="group.key" :aria-label="group.title">
            <template #title>
              <el-icon><component :is="GROUP_ICONS[group.key]" /></el-icon>
              <span>{{ group.title }}</span>
            </template>
            <el-menu-item v-for="item in group.items" :key="item.path" :index="item.path" :aria-label="item.title">
              <el-icon><component :is="item.icon" /></el-icon>
              <template #title><span>{{ item.title }}</span></template>
            </el-menu-item>
          </el-sub-menu>
        </el-menu>
      </div>
    </el-aside>

    <el-container class="layout__workspace" direction="vertical">
      <el-header class="layout__header" height="48px">
        <div class="layout__header-left">
          <button
            v-if="!narrow"
            type="button"
            class="layout__hamburger"
            :title="sidebarCollapsed ? '展开菜单' : '折叠菜单'"
            @click="layout.toggleSidebar()"
          >
            <el-icon :size="18">
              <Expand v-if="sidebarCollapsed" />
              <Fold v-else />
            </el-icon>
          </button>

          <el-breadcrumb v-if="layout.showBreadcrumb" separator="/" class="layout__breadcrumb">
            <el-breadcrumb-item :to="{ path: '/' }">首页</el-breadcrumb-item>
            <el-breadcrumb-item
              v-for="(crumb, idx) in breadcrumbs"
              :key="`${crumb.title}-${idx}`"
              :to="crumb.to ? { path: crumb.to } : undefined"
            >
              {{ crumb.title }}
            </el-breadcrumb-item>
          </el-breadcrumb>
          <span v-else class="layout__page">{{ route.meta.title ?? '' }}</span>
        </div>

        <div class="layout__header-right">
          <button
            type="button"
            class="layout__icon-btn layout__bell-btn"
            :class="{ 'has-unread': deskNotice.unreadCount.value > 0 }"
            data-testid="header-message-bell"
            :title="bellTooltip"
            :aria-label="bellTooltip"
            @click="openMessages"
          >
            <el-icon :size="17"><Bell /></el-icon>
            <span
              v-if="deskNotice.badgeText.value"
              class="layout__bell-badge"
              data-testid="header-message-badge"
            >
              {{ deskNotice.badgeText.value }}
            </span>
          </button>

          <button type="button" class="layout__icon-btn" title="菜单搜索 (Ctrl+K)" @click="layout.searchOpen = true">
            <el-icon :size="16"><Search /></el-icon>
          </button>

          <button type="button" class="layout__icon-btn" title="全屏切换" @click="toggleFullscreen">
            <el-icon :size="16"><FullScreen /></el-icon>
          </button>

          <button type="button" class="layout__icon-btn" title="布局与主题设置" @click="layout.drawerOpen = true">
            <el-icon :size="16"><Operation /></el-icon>
          </button>

          <span class="layout__divider" />

          <div class="layout__account">
            <el-popover
              trigger="hover"
              placement="bottom-end"
              :width="268"
              :offset="10"
              :show-after="60"
              :hide-after="120"
            >
              <template #reference>
                <button
                  type="button"
                  class="layout__avatar-trigger"
                  data-testid="header-account-trigger"
                  :aria-label="session.account?.displayName ? `当前账号：${session.account.displayName}` : '当前账号信息'"
                >
                  <span class="layout__avatar" aria-hidden="true">{{ userInitial }}</span>
                </button>
              </template>
              <div class="account-card" data-testid="header-account-card">
                <div class="account-card__head">
                  <span class="account-card__avatar" aria-hidden="true">{{ userInitial }}</span>
                  <div class="account-card__identity">
                    <strong class="account-card__name">{{ session.account?.displayName || '当前用户' }}</strong>
                    <span class="account-card__status">当前登录账号</span>
                  </div>
                </div>
                <div v-if="session.account?.organizationName" class="account-card__row">
                  <span class="account-card__label">所属机构</span>
                  <span class="account-card__org">{{ session.account.organizationName }}</span>
                </div>
                <div v-if="session.roles.length" class="account-card__row">
                  <span class="account-card__label">当前角色</span>
                  <div class="account-card__roles">
                    <el-tag
                      v-for="role in session.roles"
                      :key="role"
                      size="small"
                      type="info"
                      effect="plain"
                    >
                      {{ roleLabel(role) }}
                    </el-tag>
                  </div>
                </div>
              </div>
            </el-popover>

            <el-button link class="layout__logout" @click="logout">
              <el-icon><SwitchButton /></el-icon>
              <span>退出</span>
            </el-button>
          </div>
        </div>
      </el-header>

      <TagsView v-if="layout.showTagsView" />

      <el-main class="layout__main">
        <div class="layout__content">
          <router-view :key="`${route.path}:${layout.refreshSeed}`" />
        </div>
      </el-main>
    </el-container>

    <MenuSearchDialog :open="layout.searchOpen" :groups="groups" @close="layout.searchOpen = false" />
    <ThemeSettingsDrawer :open="layout.drawerOpen" @close="layout.drawerOpen = false" />
  </el-container>
</template>

<style scoped>
.layout {
  min-height: 100vh;
  background: var(--admin-background);
}

.layout__aside {
  position: sticky;
  top: 0;
  display: flex;
  flex-direction: column;
  height: 100vh;
  transition: width 0.18s ease;
  overflow: hidden;
  z-index: 10;
}

.layout--dark .layout__aside {
  background: #001529;
  box-shadow: 2px 0 6px rgba(0, 21, 41, 0.16);
}

.layout--light .layout__aside {
  background: #ffffff;
  border-right: 1px solid var(--admin-border);
}

.layout__brand {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 48px;
  padding: 0 16px;
  text-decoration: none;
  flex-shrink: 0;
  overflow: hidden;
}

.layout--dark .layout__brand {
  background: #002140;
}

.layout--light .layout__brand {
  border-bottom: 1px solid var(--admin-border-subtle);
}

.layout__logo {
  display: inline-flex;
  width: 26px;
  height: 26px;
  flex-shrink: 0;
}

.layout__logo svg {
  width: 100%;
  height: 100%;
}

.layout__brand-title {
  font-size: 15px;
  font-weight: 600;
  white-space: nowrap;
  letter-spacing: 0.02em;
}

.layout--dark .layout__brand-title {
  color: #ffffff;
}

.layout--light .layout__brand-title {
  color: #1f2329;
}

.layout__menu-wrap {
  flex: 1;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 6px 0 14px;
}

.layout__menu {
  border-right: 0 !important;
  --el-menu-item-height: 40px;
  --el-menu-sub-item-height: 38px;
}

/* 经典 #001529 暗色侧栏样式 */
.layout--dark .layout__menu {
  --el-menu-bg-color: #001529;
  --el-menu-text-color: rgba(255, 255, 255, 0.68);
  --el-menu-hover-bg-color: transparent;
  --el-menu-active-color: #ffffff;
}

.layout--dark .layout__menu :deep(.el-sub-menu__title) {
  color: rgba(255, 255, 255, 0.85);
  font-size: 13.5px;
}

.layout--dark .layout__menu :deep(.el-sub-menu__title:hover) {
  color: #ffffff;
  background-color: rgba(255, 255, 255, 0.05);
}

.layout--dark .layout__menu :deep(.el-sub-menu .el-menu) {
  background-color: #000c17;
}

.layout--dark .layout__menu :deep(.el-menu-item) {
  margin: 2px 8px;
  border-radius: 4px;
  font-size: 13.5px;
  color: rgba(255, 255, 255, 0.68);
}

.layout--dark .layout__menu :deep(.el-menu-item:hover) {
  color: #ffffff;
  background-color: rgba(255, 255, 255, 0.08);
}

.layout--dark .layout__menu :deep(.el-menu-item.is-active) {
  background: var(--el-color-primary);
  color: #ffffff;
  font-weight: 500;
}

/* 清爽浅色侧栏样式 */
.layout--light .layout__menu {
  --el-menu-bg-color: #ffffff;
  --el-menu-text-color: #4e5969;
  --el-menu-hover-bg-color: #f5f7fa;
}

.layout--light .layout__menu :deep(.el-sub-menu__title) {
  color: #1f2329;
  font-weight: 500;
  font-size: 13.5px;
}

.layout--light .layout__menu :deep(.el-menu-item) {
  margin: 2px 8px;
  border-radius: 4px;
  font-size: 13.5px;
}

.layout--light .layout__menu :deep(.el-menu-item.is-active) {
  background: var(--admin-brand-surface);
  color: var(--el-color-primary);
  font-weight: 500;
}

.is-collapsed .layout__menu :deep(.el-menu-item) {
  margin: 4px 6px;
}

.layout__workspace {
  min-width: 0;
  flex: 1;
}

.layout__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 0 16px 0 8px;
  border-bottom: 1px solid var(--admin-border);
  background: #ffffff;
}

.layout__header-left {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.layout__hamburger {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: #595959;
  cursor: pointer;
}

.layout__hamburger:hover {
  background: #f5f7fa;
  color: var(--el-color-primary);
}

.layout__breadcrumb {
  font-size: 13px;
}

.layout__page {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  font-size: 14px;
  font-weight: 500;
  color: var(--admin-text);
}

.layout__header-right {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.layout__icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: #595959;
  cursor: pointer;
}

.layout__icon-btn:hover {
  background: #f5f7fa;
  color: var(--el-color-primary);
}

.layout__bell-btn {
  position: relative;
  margin-right: 2px;
}

.layout__bell-btn.has-unread {
  color: #1f2329;
}

.layout__bell-badge {
  position: absolute;
  top: 1px;
  right: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: 999px;
  background: #f5222d;
  color: #ffffff;
  font-size: 10.5px;
  font-weight: 700;
  line-height: 1;
  font-variant-numeric: tabular-nums;
  box-shadow: 0 0 0 1.5px #ffffff, 0 2px 5px rgba(245, 34, 45, 0.32);
  box-sizing: border-box;
  transform: translateX(22%);
  pointer-events: none;
}

.layout__divider {
  width: 1px;
  height: 16px;
  background: var(--admin-border);
  margin: 0 8px;
}

.layout__account {
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 6px;
}

.layout__avatar-trigger {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 2px;
  border: 0;
  border-radius: 50%;
  background: transparent;
  cursor: pointer;
  transition: background-color 0.15s ease, box-shadow 0.15s ease;
}

.layout__avatar-trigger:hover,
.layout__avatar-trigger:focus-visible {
  background: var(--admin-brand-surface);
  box-shadow: 0 0 0 2px var(--el-color-primary-light-7);
  outline: none;
}

.layout__avatar {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: var(--el-color-primary);
  color: #fff;
  font-size: 12.5px;
  font-weight: 600;
  flex-shrink: 0;
}

.account-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 2px;
}

.account-card__head {
  display: flex;
  align-items: center;
  gap: 10px;
  padding-bottom: 10px;
  border-bottom: 1px solid #f0f2f5;
}

.account-card__avatar {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  background: var(--el-color-primary);
  color: #ffffff;
  font-size: 15px;
  font-weight: 600;
  flex-shrink: 0;
}

.account-card__identity {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.account-card__name {
  font-size: 14px;
  font-weight: 600;
  color: #1f2329;
  line-height: 1.35;
  overflow-wrap: anywhere;
}

.account-card__status {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11.5px;
  color: #64748b;
}

.account-card__status::before {
  content: '';
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #16a34a;
}

.account-card__row {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.account-card__label {
  font-size: 11.5px;
  color: #8c8c8c;
  line-height: 1.2;
}

.account-card__org {
  font-size: 13px;
  font-weight: 500;
  color: #262626;
  line-height: 1.45;
  overflow-wrap: anywhere;
}

.account-card__roles {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.layout__logout {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  margin-left: 4px;
  color: #595959;
}

.layout__logout:hover {
  color: var(--el-color-danger);
}

.layout__main {
  padding: 16px;
  background: var(--admin-background);
}

.layout__content {
  max-width: 1680px;
  margin: 0 auto;
}

@media (max-width: 640px) {
  .layout__header {
    gap: 6px;
    padding: 0 8px;
  }

  .layout__breadcrumb {
    overflow: hidden;
    white-space: nowrap;
  }

  .layout__breadcrumb :deep(.el-breadcrumb__item:not(:last-child)) {
    display: none;
  }

  .layout__breadcrumb :deep(.el-breadcrumb__inner) {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .layout__divider {
    display: none;
  }

  .layout__main {
    padding: 8px;
  }
}
</style>
