import type { ApiClient } from '@/core/http/api-client'
import { registerErrorMessages } from '@/core/http/api-error'

// 契约 contracts/openapi-checkin-workbench.yaml 1.0.0：机构操作员网页端输码或点按核销。

registerErrorMessages({
  CHECKIN_REPEATED: '该凭证已经核销过了，请勿重复核销',
  CHECKIN_EXPIRED: '该场次核销时间已结束，无法直接核销',
  CHECKIN_OTHER_ORGANIZATION: '该核销码不属于本机构的场馆或活动',
  CHECKIN_SESSION_MISMATCH: '该核销码不属于当前选定的场次',
  CHECKIN_CANCELLED: '该预约或报名凭证已取消，无法核销',
  CHECKIN_UNPAID: '该报名单尚未完成付款，无法核销',
  CHECKIN_NOT_OPEN: '尚未到达该场次的检票/签到开放时间',
})

export type CheckinKind = 'ACTIVITY' | 'VENUE'

export interface CheckinVerificationRecord {
  kind: CheckinKind
  recordId: string
  outcome: string
  codeTail: string
  holderMasked: string | null
  title: string | null
  checkedAt: string
}

export function createCheckinVerificationApi(http: ApiClient) {
  return {
    verify(code: string, sessionKind?: CheckinKind, sessionId?: string): Promise<CheckinVerificationRecord> {
      return http.post<CheckinVerificationRecord>('/api/v1/checkin-workbench/verifications', {
        code: code.trim(),
        method: 'MANUAL',
        ...(sessionKind && sessionId ? { sessionKind, sessionId } : {}),
      })
    },
  }
}
