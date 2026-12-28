interface ConversationReadOptions {
  isCurrent: () => boolean
  list: (page: number, size: number) => Promise<{
    hasMore: boolean
    items: { conversationId: string; unreadCount: number }[]
  }>
  read: (id: string) => Promise<unknown>
}

// Each chat has its own read cursor. Read the full list before any writes can change its order.
export async function readUnreadConversations(options: ConversationReadOptions): Promise<'done' | 'changed' | 'failed'> {
  const seen = new Set<string>()
  const unread = new Set<string>()
  try {
    for (let page = 1; ; page++) {
      if (!options.isCurrent()) return 'changed'
      const result = await options.list(page, 20)
      const start = seen.size
      for (const row of result.items) {
        if (!row.conversationId) return 'failed'
        seen.add(row.conversationId)
        if (row.unreadCount > 0) unread.add(row.conversationId)
      }
      if (!result.hasMore) break
      if (start === seen.size) return 'failed'
    }
    for (const id of unread) {
      if (!options.isCurrent()) return 'changed'
      await options.read(id)
    }
    return options.isCurrent() ? 'done' : 'changed'
  } catch {
    return options.isCurrent() ? 'failed' : 'changed'
  }
}
