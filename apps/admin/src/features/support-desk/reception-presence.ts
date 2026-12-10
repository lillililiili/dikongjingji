import { computed, inject, onBeforeUnmount, onMounted, provide, ref, watch, type InjectionKey } from 'vue'

import { http } from '@/core/http'
import { ApiRequestError, errorMessage } from '@/core/http/api-error'
import { createReceptionApi, type ReceptionStatus } from './support-desk-api'

/** The lease belongs to the signed-in desk, so it lives in the admin layout across page changes. */
export function provideReception(roles: () => readonly string[]) {
  const api = createReceptionApi(http)
  const eligible = computed(() => roles().includes('PLATFORM_SUPPORT'))
  const supervisor = computed(() => roles().includes('PLATFORM_OPERATOR'))
  const status = ref<ReceptionStatus | null>(null)
  const busy = ref(false)
  const error = ref('')
  let revision = 0
  let mounted = false
  let timer: number | undefined
  let channel: BroadcastChannel | undefined
  let retryMs = 1000

  async function synchronize(accepting?: boolean) {
    if (!mounted || !eligible.value || (accepting === undefined && busy.value)) return
    window.clearTimeout(timer)
    const current = ++revision
    let denied = false
    if (accepting !== undefined) busy.value = true
    try {
      const next = accepting !== undefined ? await api.setAccepting(accepting)
        : status.value?.accepting ? await api.heartbeat() : await api.status()
      if (current !== revision) return
      status.value = next
      error.value = ''
      retryMs = 1000
      if (accepting !== undefined) channel?.postMessage('changed')
    } catch (failure) {
      if (current === revision) {
        error.value = errorMessage(failure)
        denied = failure instanceof ApiRequestError && (failure.status === 401 || failure.status === 403)
        if (denied) status.value = null
      }
    } finally {
      if (current === revision) {
        busy.value = false
        const seconds = status.value?.accepting ? status.value.heartbeatSeconds : 30
        if (!denied) {
          timer = window.setTimeout(() => void synchronize(), error.value ? retryMs : Math.max(1, seconds) * 1000)
          if (error.value) retryMs = Math.min(retryMs * 2, 15_000)
        }
      }
    }
  }

  const refresh = () => { void synchronize() }
  const foreground = () => { if (!document.hidden) refresh() }
  function stop() {
    ++revision
    window.clearTimeout(timer)
    status.value = null
    busy.value = false
    error.value = ''
  }
  onMounted(() => {
    mounted = true
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel('support-reception-changes')
      channel.onmessage = refresh
    }
    window.addEventListener('online', refresh)
    document.addEventListener('visibilitychange', foreground)
    refresh()
  })
  watch(eligible, enabled => { stop(); if (enabled) refresh() })
  onBeforeUnmount(() => {
    mounted = false
    stop()
    channel?.close()
    window.removeEventListener('online', refresh)
    document.removeEventListener('visibilitychange', foreground)
  })
  const value = { eligible, supervisor, status, busy, error, refresh, setAccepting: (on: boolean) => synchronize(on) }
  provide(receptionKey, value)
  return value
}

export const receptionKey: InjectionKey<ReturnType<typeof provideReception>> = Symbol('platformReception')
export function useReception() {
  const value = inject(receptionKey)
  if (!value) throw new Error('客服接待需要管理工作台会话')
  return value
}
