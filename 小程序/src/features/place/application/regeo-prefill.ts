import type { MapAddress, MapPoint } from '../domain/map-place'

// After the pin stops, ask the server for the address of the spot once (GET /api/v1/platform/map/regeo)
// and hand it to the page to prefill the address field. The request waits until the pin has been still
// for 500 ms; starting a new drag, typing an address or leaving the page drops the pending request, and a
// response that arrives after any of those is ignored. A failure or "no address" (204) leaves the field
// as it was: the address is then typed by hand, as before.
export const REGEO_SETTLE_MS = 500

export interface RegeoPrefill {
  // The pin came to rest at this point.
  settled(point: MapPoint): void
  // A drag started, the address was typed, or the page is going away.
  cancel(): void
}

export function createRegeoPrefill(options: {
  reverse: (point: MapPoint) => Promise<MapAddress | null>
  onAddress: (address: MapAddress, point: MapPoint) => void
  settleMs?: number
}): RegeoPrefill {
  const settleMs = options.settleMs ?? REGEO_SETTLE_MS
  let timer: ReturnType<typeof setTimeout> | null = null
  let revision = 0

  function cancel(): void {
    revision++
    if (timer !== null) clearTimeout(timer)
    timer = null
  }

  function settled(point: MapPoint): void {
    cancel()
    const asked = revision
    timer = setTimeout(() => {
      timer = null
      options.reverse(point).then(
        (address) => {
          if (asked === revision && address) options.onAddress(address, point)
        },
        // Quietly keep the hand-typed address.
        () => undefined,
      )
    }, settleMs)
  }

  return { settled, cancel }
}
