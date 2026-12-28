import { ref, watch } from 'vue'
import type { CartApi } from '../data/cart-api'
import type { CartItem, DeliveryMode } from '../domain/cart'

export interface DeliverySelection {
  token: string
  cityCode: string
  items: CartItem[]
}

// Individual lines have modes but no pickup point IDs. Only the checkout preview
// can tell whether multiple pickup offers can be collected at the same store.
export function useCartDelivery(selection: () => DeliverySelection | null, api: Pick<CartApi, 'preview'>) {
  const tag = ref('')
  const blocked = ref(false)
  function show(modes: DeliveryMode[]) {
    blocked.value = modes.length === 0
    tag.value = modes.includes('PICKUP') ? (modes.includes('EXPRESS') ? '可自提' : '到店自提') : ''
  }
  watch(selection, (value, _, onCleanup) => {
    blocked.value = false
    tag.value = ''
    if (!value || !value.items.length) return
    const { items, token, cityCode } = value
    if (items.some(item => !item.deliveryModes.length)) return
    const common = items[0].deliveryModes.filter(mode => items.every(item => item.deliveryModes.includes(mode)))
    if (items.length === 1 || !common.includes('PICKUP')) {
      show(common)
      return
    }

    let active = true
    const timer = setTimeout(async () => {
      try {
        const preview = await api.preview(token, {
          cityCode, source: { kind: 'CART', cartItemIds: items.map(item => item.cartItemId) },
          deliveryMode: null, addressId: null,
        })
        if (active) show(preview.deliveryOptions.map(option => option.mode))
      } catch {
        // Withhold the badge. The confirmation page will recheck the selection.
      }
    }, 250)
    onCleanup(() => { active = false; clearTimeout(timer) })
  }, { immediate: true })
  return { tag, blocked }
}
