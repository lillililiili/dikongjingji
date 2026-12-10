import { computed, shallowReactive } from 'vue'

import { DESK_DRAFT_STORAGE_KEY, tokenStore } from '@/core/auth/token-store'
import { newRequestUuid } from '@/core/http/request-id'
import type { DeskSide, SupportMessage } from './support-desk-api'

interface Draft {
  text: string
  requestId?: string
}

function readDrafts(): Map<string, Draft> {
  try {
    const entries = JSON.parse(sessionStorage.getItem(DESK_DRAFT_STORAGE_KEY) ?? '[]')
    return new Map(entries.filter(([key, value]: [unknown, Draft]) => typeof key === 'string'
      && typeof value?.text === 'string' && (!value.requestId || typeof value.requestId === 'string')))
  } catch {
    return new Map()
  }
}

function createRegistry(persist: boolean) {
  return {
    generation: tokenStore.generation,
    persist,
    drafts: shallowReactive(persist ? readDrafts() : new Map<string, Draft>()),
    pending: shallowReactive(new Set<string>()),
  }
}

let session: ReturnType<typeof createRegistry> | undefined

export function openReplyDraft(side: DeskSide, conversationId: string) {
  const signedIn = tokenStore.hasLogin()
  if (signedIn && session?.generation !== tokenStore.generation) session = createRegistry(true)
  const registry = signedIn && session ? session : createRegistry(false)
  const key = `${side}/${conversationId}`

  function update(value?: Draft) {
    if (tokenStore.generation !== registry.generation) return
    if (value?.text) registry.drafts.set(key, value)
    else registry.drafts.delete(key)
    if (!registry.persist || !tokenStore.hasLogin()) return
    try {
      if (registry.drafts.size) sessionStorage.setItem(DESK_DRAFT_STORAGE_KEY, JSON.stringify([...registry.drafts]))
      else sessionStorage.removeItem(DESK_DRAFT_STORAGE_KEY)
    } catch {
      // Blocked storage still allows switching conversations in this tab.
    }
  }

  const draft = computed({
    get: () => registry.drafts.get(key)?.text ?? '',
    set: (text: string) => update({ text }),
  })
  const sending = computed(() => registry.pending.has(key))

  async function submit(reply: (id: string, text: string, requestId: string) => Promise<SupportMessage>) {
    const current = registry.drafts.get(key)
    if (!current || sending.value) return
    if (registry.generation !== tokenStore.generation) throw new Error('登录账号已变更，请重新打开会话')
    const requestId = current.requestId ?? newRequestUuid()
    // Keep the same ID after an uncertain delivery, including a reload or a switch.
    update({ text: current.text, requestId })
    registry.pending.add(key)
    try {
      const result = await reply(conversationId, current.text.trim(), requestId)
      if (registry.drafts.get(key)?.requestId === requestId) update()
      return result
    } finally {
      registry.pending.delete(key)
    }
  }

  return { draft, sending, submit }
}
