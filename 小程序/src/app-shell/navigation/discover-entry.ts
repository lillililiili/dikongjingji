import type { DiscoverChannel } from '@/features/content/domain/content'

// switchTab does not carry a query. Clear the intent after the first refresh, including a cold start.
let pending: { channel: DiscoverChannel } | undefined

export function openDiscoverChannel(channel: DiscoverChannel): void {
  const target = { channel }
  pending = target
  uni.switchTab({
    url: '/pages/discover/index',
    fail: () => {
      if (pending === target) pending = undefined
      uni.showToast({ title: '打开失败，请重试', icon: 'none' })
    },
  })
}

export function takeDiscoverChannel(): DiscoverChannel | undefined {
  const channel = pending?.channel
  pending = undefined
  return channel
}
