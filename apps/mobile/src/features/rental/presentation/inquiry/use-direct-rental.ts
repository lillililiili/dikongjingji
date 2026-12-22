import { computed, ref, watch, type ComputedRef, type Ref } from 'vue'

import { ApiRequestError } from '@/shared/http/public-api-request'
import type { RentalApi } from '../../data/rental-api'
import type { DirectRentalPreview, RentalOfferView } from '../../domain/rental'
import type { RentalInquiryDraft } from '../../application/rental-form'

/** 只采纳当前供给、日期及数量的试算。预览不占用档期。 */
export function useDirectRental(
  api: RentalApi,
  offer: ComputedRef<RentalOfferView | null>,
  draft: Ref<RentalInquiryDraft>,
  token: () => string | null,
  login: () => void,
) {
  const direct = computed(() => offer.value?.rentalMode === 'DIRECT')
  const price = ref<DirectRentalPreview | null>(null)
  const previewError = ref('')
  const agreed = ref(false)
  const retry = ref(0)
  const available = computed(() => !!price.value && price.value.availableQuantity >= draft.value.quantity)
  function refreshPrice(): void {
    retry.value++
  }
  watch(draft, () => { agreed.value = false }, { flush: 'sync' })
  watch([offer, token, () => draft.value.startDate, () => draft.value.days, () => draft.value.quantity, retry],
    (_, __, onCleanup) => {
      price.value = null
      previewError.value = ''
      agreed.value = false
      const auth = token()
      const current = offer.value
      if (!direct.value || !auth || !current?.onlinePayment) return
      const { startDate, days, quantity } = draft.value
      let active = true
      const timer = setTimeout(async () => {
        try {
          const result = await api.previewDirect(auth, current.offerId, startDate, days, quantity)
          if (!active) return
          price.value = result
          const updated = { ...draft.value }
          if (!result.delivery) {
            updated.handoverMode = 'PICKUP'
            updated.returnMode = 'DROP_OFF'
          } else if (!result.pickupPoint) {
            updated.handoverMode = 'DELIVERY'
            updated.returnMode = 'COLLECT'
          }
          draft.value = updated
        } catch (error) {
          if (!active) return
          if (error instanceof ApiRequestError && error.status === 401) {
            login()
            return
          }
          previewError.value = error instanceof ApiRequestError && error.status === 400
            ? '请检查租期和台数，租金可能超出单笔限额' : '未能核对可租台数和租金，请重试'
        }
      }, 180)
      onCleanup(() => {
        active = false
        clearTimeout(timer)
      })
    }, { immediate: true, flush: 'sync' })
  return { direct, price, previewError, agreed, available, refreshPrice }
}
