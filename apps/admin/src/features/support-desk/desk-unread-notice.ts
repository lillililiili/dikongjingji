import { hasBusiness } from '@/core/auth/business'
import { computed, inject, provide, ref, watch, type ComputedRef, type InjectionKey, type Ref } from 'vue'

import { http } from '@/core/http'
import type { ApiClient } from '@/core/http/api-client'

import { createSupportDeskApi, type DeskScope, type DeskSide } from './support-desk-api'
import { provideDeskRealtime } from './use-desk-realtime'

export interface DeskNoticeTarget {
  side: DeskSide
  path: string
  label: string
  scope?: DeskScope
}

export interface DeskNoticeContext {
  target: DeskNoticeTarget | null
  unreadCount: Readonly<Ref<number>>
  badgeText: ComputedRef<string>
  setUnread(count: number): void
  refresh(): void
}

export function resolveDeskNoticeTarget(roles: readonly string[]): DeskNoticeTarget | null {
  if (roles.includes('PLATFORM_SUPPORT') || roles.includes('PLATFORM_OPERATOR')) {
    return {
      side: 'platform',
      path: '/support/conversations',
      label: '在线客服',
      scope: roles.includes('PLATFORM_SUPPORT') ? 'MINE' : 'ALL',
    }
  }
  if (roles.includes('PROVIDER_OPERATOR') && hasBusiness(roles)) {
    return {
      side: 'provider',
      path: '/workbench/conversations',
      label: '客户咨询',
    }
  }
  return null
}

const deskNoticeKey: InjectionKey<DeskNoticeContext> = Symbol('deskUnreadNotice')

/**
 * 顶栏全局消息提醒：登录进入系统后即建立与当前角色对应的会话实时通道并同步未读总数；
 * 仅在会话工作台与铃铛统计范围一致时复用列表结果。切到待接入等其他队列时，铃铛继续独立同步。
 */
export function provideDeskNotice(
  roles: () => readonly string[],
  currentPath: () => string,
  client: ApiClient = http,
  currentScope: () => unknown = () => undefined,
): DeskNoticeContext {
  const target = resolveDeskNoticeTarget(roles())
  const unreadCount = ref(0)
  const badgeText = computed(() => {
    if (unreadCount.value <= 0) return ''
    return unreadCount.value > 99 ? '99+' : String(unreadCount.value)
  })

  function setUnread(count: number): void {
    unreadCount.value = Math.max(0, Math.trunc(count))
  }

  let manualRefresh = () => {}

  if (target) {
    const api = createSupportDeskApi(client, target.side)
    const onInboxRoute = () => {
      const path = currentPath()
      if (target.scope && currentScope() && currentScope() !== target.scope) return false
      return path === target.path || path.startsWith(`${target.path}/`)
    }
    const sync = async (): Promise<void> => {
      if (onInboxRoute()) return
      const page = await api.conversations(target.scope ? { scope: target.scope } : {}, 1, 1)
      if (!onInboxRoute()) setUnread(page.unreadCount)
    }
    const channel = provideDeskRealtime(api, sync, () => true)
    manualRefresh = () => {
      void channel.refresh()
    }
    watch(onInboxRoute, (onInbox, wasOnInbox) => {
      if (wasOnInbox && !onInbox) {
        void channel.refresh()
      }
    })
  }

  const context: DeskNoticeContext = {
    target,
    unreadCount,
    badgeText,
    setUnread,
    refresh: manualRefresh,
  }
  provide(deskNoticeKey, context)
  return context
}

export function useDeskNotice(): DeskNoticeContext | null {
  return inject(deskNoticeKey, null)
}
