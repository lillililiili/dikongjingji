import type { DiscoverChannel } from '@/features/content/domain/content'

// switchTab cannot carry a query. Consume the requested channel once on the next show.
let requested: DiscoverChannel | undefined
export function openDiscover(channel: DiscoverChannel) {
  requested = channel
  uni.switchTab({
    url: '/pages/discover/index',
    fail: () => { requested = undefined },
  })
}
export function takeDiscoverChannel() {
  const channel = requested
  requested = undefined
  return channel
}
