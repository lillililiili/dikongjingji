import type { ApiClient } from '@/core/http/api-client'
import type { OwnOrganization } from '../organization-self/organization-self-api'
import type { AttachmentPurpose, OpsOrganizationDetail, QualificationDraft, ReviewDecision } from './organization-api'

export interface QualificationReviewPage {
  detail: OpsOrganizationDetail
  canReview: boolean
}

export function qualificationWorkflow(http: ApiClient, organizationId?: string) {
  const base = organizationId
    ? '/api/v1/ops/organizations/' + encodeURIComponent(organizationId)
    : '/api/v1/provider/organization'
  const qualification = base + '/qualification'
  const attachment = (id: string) => base + '/attachments/' + encodeURIComponent(id)
  return {
    read: () => http.get<OwnOrganization>(base),
    reviewPage: () => http.get<QualificationReviewPage>(qualification + '/review'),
    save(form: QualificationDraft, version: number | null, submit: boolean) {
      return http.put<OwnOrganization>(qualification + (submit ? '' : '/draft'), { ...form, version })
    },
    reopen: (action: 'withdraw' | 'change', version: number | null) =>
      http.post<OwnOrganization>(qualification + '/' + action, { version }),
    review: (decision: ReviewDecision, reason: string, version: number, confirmedLegacyLicense?: string) =>
      http.post<OpsOrganizationDetail>(qualification + '/review', { decision, reason, version, confirmedLegacyLicense }),
    upload(file: File, purpose: AttachmentPurpose) {
      const form = new FormData()
      form.append('file', file, file.name)
      form.append('purpose', purpose)
      return http.request<OwnOrganization>('POST', base + '/attachments', { form })
    },
    classify: (id: string, purpose: AttachmentPurpose) => http.put<OwnOrganization>(attachment(id) + '/purpose', { purpose }),
    remove: (id: string) => http.delete<OwnOrganization>(attachment(id)),
    download: (id: string) => http.download(attachment(id) + '/content'),
  }
}
