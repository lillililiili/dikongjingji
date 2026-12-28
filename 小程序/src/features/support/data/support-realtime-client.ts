import { publicRequest, resolvePublicApiUrl } from '@/shared/http/public-api-request'
import { getBookingAuthContext } from '@/features/inspection/application/service-flow/booking-auth-context'
import { createSupportRealtime } from '../application/support-realtime'

export function customerRealtime(options: Pick<Parameters<typeof createSupportRealtime>[0], 'sync' | 'accepts' | 'onState'>) {
  return createSupportRealtime({
    ...options,
    getAccount: () => getBookingAuthContext().getPrincipalId(),
    async getUrl() {
      const token = getBookingAuthContext().getAccessToken()
      if (!token) throw new Error('请先登录')
      const { ticket } = await publicRequest<{ ticket: string }>({
        url: '/api/v1/support/realtime/ticket', method: 'POST', headers: { Authorization: 'Bearer ' + token },
        data: { scope: 'CUSTOMER' },
      })
      if (!ticket) throw new Error('未取得客服连接凭证')
      const url = await resolvePublicApiUrl('/api/v1/support/realtime/ws')
      return url.replace(/^http/, 'ws') + '?ticket=' + encodeURIComponent(ticket)
    },
    connect: url => uni.connectSocket({ url, complete: () => {} }),
  })
}
