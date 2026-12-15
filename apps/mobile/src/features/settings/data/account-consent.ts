import { ApiRequestError, publicRequest } from '@/shared/http/public-api-request'
import type { PublishedAgreement } from '../domain/agreement'

export interface AgreementVersions {
  userAgreementVersion: string
  privacyPolicyVersion: string
  childPrivacyRulesVersion?: string | null
}

export interface AccountConsent extends AgreementVersions {
  acceptedAt: string | null
  childPrivacyAcceptedAt?: string | null
}

// 登录前只能读取公开正文。把勾选时的版本留到登录后核对。
export async function publishedAgreementVersions(): Promise<AgreementVersions> {
  const [user, privacy, child] = await Promise.all([
    publicRequest<PublishedAgreement>({ method: 'GET', url: '/api/v1/platform/agreements/USER_AGREEMENT' }),
    publicRequest<PublishedAgreement>({ method: 'GET', url: '/api/v1/platform/agreements/PRIVACY_POLICY' }),
    publicRequest<PublishedAgreement>({ method: 'GET', url: '/api/v1/platform/agreements/CHILD_PRIVACY_RULES' })
      .catch((error: unknown) => {
        if (error instanceof ApiRequestError && error.status === 404) return null
        throw error
      }),
  ])
  if (!user.version || !privacy.version || (child && !child.version)) throw new Error('平台协议版本不完整')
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
