import { describe, expect, it, vi } from 'vitest'
import { readUnreadConversations } from '../application/conversation-read'

const row = (conversationId: string, unreadCount = 1) => ({ conversationId, unreadCount })

describe('read all support replies', () => {
  it('collects unseen pages before writing and skips duplicate or read conversations', async () => {
    const calls: string[] = []
    const result = await readUnreadConversations({
      isCurrent: () => true,
      list: async page => {
        calls.push('list' + page)
        return { hasMore: page === 1, items: page === 1 ? [row('a'), row('b', 0)] : [row('a'), row('c')] }
      },
      read: async id => calls.push(id),
    })
    expect(result).toBe('done')
    expect(calls).toEqual(['list1', 'list2', 'a', 'c'])
  })

  it('stops on account change before writing another receipt', async () => {
    let current = true
    const read = vi.fn(async () => { current = false })
    expect(await readUnreadConversations({
      isCurrent: () => current, read,
      list: async () => ({ hasMore: false, items: [row('a'), row('b')] }),
    })).toBe('changed')
    expect(read).toHaveBeenCalledTimes(1)
  })

  it('does not issue writes if pagination stalls', async () => {
    const read = vi.fn()
    expect(await readUnreadConversations({
      isCurrent: () => true, read, list: async () => ({ hasMore: true, items: [row('x')] }),
    })).toBe('failed')
    expect(read).not.toHaveBeenCalled()
  })

  it('reports a rejected receipt so the caller cannot silently clear all notifications', async () => {
    expect(await readUnreadConversations({
      isCurrent: () => true,
      list: async () => ({ hasMore: false, items: [row('a')] }),
      read: async () => { throw new Error('offline') },
    })).toBe('failed')
  })
})
