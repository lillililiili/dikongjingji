// Only an explicit channel change can resume playback. A card always opens its own video.
const lastWatched = new Map<string, string>()

export function rememberVideo(city: string, id: string): void {
  lastWatched.set(city, id)
}

export async function channelStartVideo(
  city: string,
  ids: string[],
  hasMore: boolean,
  checkVisible: (id: string) => Promise<unknown>,
): Promise<string | null> {
  const first = ids[0]
  if (!first) return null
  const previous = lastWatched.get(city)
  if (!previous) return first
  if (ids.includes(previous)) return previous
  // An item watched by swiping may be outside the loaded pages. Revalidate it in this city.
  if (hasMore) {
    try {
      await checkVisible(previous)
      return previous
    } catch {
      return first
    }
  }
  return first
}
