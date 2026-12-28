import { getBookingAuthContext } from '@/features/inspection/application/service-flow/booking-auth-context'
import { createProductInterests } from '../application/product-interests'

const key = 'mall.product-interests.v1'
export const productInterests = createProductInterests({
  read: () => uni.getStorageSync(key),
  write: value => uni.setStorageSync(key, value),
  owner: () => getBookingAuthContext().getPrincipalId(),
  now: () => Date.now(),
})
