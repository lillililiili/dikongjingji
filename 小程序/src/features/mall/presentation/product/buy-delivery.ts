import { onScopeDispose, ref } from 'vue'
import type { DeliveryMode, DeliveryOption } from '../../domain/cart'

// What the 规格与数量 sheet shows about delivery: the options of the confirm page's preview of the
// offer, the one it picked and its shipping fee. Null for a guest, who sees the shipping note.
export interface MallBuyDelivery {
  options: DeliveryOption[]
  mode: DeliveryMode | null
  goodsMinor: number
  shippingMinor: number
  payableMinor: number
}

export type MallBuyDeliveryLoader = (
  offerId: string,
  quantity: number,
  mode: DeliveryMode | null,
) => Promise<MallBuyDelivery | null>

// Invalidate the previous response immediately, including during the quantity debounce.
export function useBuyDelivery(load: MallBuyDeliveryLoader | null) {
  const delivery = ref<MallBuyDelivery | null>(null)
  const chosenMode = ref<DeliveryMode | null>(null)
  const pending = ref(false)
  const failed = ref(false)
  let revision = 0
  let timer: ReturnType<typeof setTimeout> | undefined

  function invalidate() {
    revision++
    clearTimeout(timer)
  }
  onScopeDispose(invalidate)

  function refresh(offerId: string, quantity: number, mode = chosenMode.value, debounce = false) {
    if (!load) return
    invalidate()
    const version = revision
    chosenMode.value = mode
    pending.value = true
    failed.value = false
    const run = async () => {
      try {
        const next = await load(offerId, quantity, mode)
        if (version !== revision) return
        delivery.value = next
        chosenMode.value = next?.mode ?? null
      } catch {
        if (version !== revision) return
        delivery.value = null
        failed.value = true
      } finally {
        if (version === revision) pending.value = false
      }
    }
    if (debounce) timer = setTimeout(run, 300)
    else void run()
  }
  return { delivery, chosenMode, pending, failed, refresh }
}
