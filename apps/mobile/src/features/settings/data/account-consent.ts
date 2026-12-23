import { ApiRequestError, publicRequest } from '@/shared/http/public-api-request'
import type { AgreementDoc, PublishedAgreement } from '../domain/agreement'

export interface AgreementVersions {
  userAgreementVersion: string
  privacyPolicyVersion: string
  childPrivacyRulesVersion?: string | null
}

export interface AccountConsent extends AgreementVersions {
  acceptedAt: string | null
  childPrivacyAcceptedAt?: string | null
}

function nonblank(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

// 展示和同意使用同一份公开正文标准。仅有版本号不能证明正文可读。
export async function readPublishedAgreement(doc: AgreementDoc): Promise<PublishedAgreement> {
  const document = await publicRequest<PublishedAgreement>({ method: 'GET', url: `/api/v1/platform/agreements/${doc}` })
  if (!nonblank(document?.title) || !nonblank(document.version) || !nonblank(document.publishedOn)
    || !Array.isArray(document.sections) || !document.sections.length
    || !document.sections.every(section => nonblank(section?.title) && nonblank(section.body))) {
    throw new Error('协议正文不完整')
  }
  return document
}

// 登录前只能读取公开正文。把勾选时的版本留到登录后核对。
export async function publishedAgreementVersions(): Promise<AgreementVersions> {
  const [user, privacy, child] = await Promise.all([
    readPublishedAgreement('USER_AGREEMENT'),
    readPublishedAgreement('PRIVACY_POLICY'),
    readPublishedAgreement('CHILD_PRIVACY_RULES')
      .catch((error: unknown) => {
        if (error instanceof ApiRequestError && error.status === 404) return null
        throw error
      }),
  ])
  return { userAgreementVersion: user.version, privacyPolicyVersion: privacy.version, childPrivacyRulesVersion: child?.version ?? null }
}

export function sameAgreementVersions(a: AgreementVersions, b: AgreementVersions): boolean {
  return a.userAgreementVersion === b.userAgreementVersion && a.privacyPolicyVersion === b.privacyPolicyVersion
    && (a.childPrivacyRulesVersion ?? null) === (b.childPrivacyRulesVersion ?? null)
}

export function accountConsent(token: string, options: { accept?: AgreementVersions; authMode?: 'captured' } = {}) {
  const { accept, authMode } = options
  return publicRequest<AccountConsent>({
    url: '/api/v1/account/agreement-consent',
    method: accept ? 'PUT' : 'GET',
    headers: { Authorization: 'Bearer ' + token },
    authMode,
    ...(accept ? { data: {
      userAgreementVersion: accept.userAgreementVersion,
      privacyPolicyVersion: accept.privacyPolicyVersion,
      ...(accept.childPrivacyRulesVersion ? { childPrivacyRulesVersion: accept.childPrivacyRulesVersion } : {}),
    } } : {}),
  })
}
