import { AGREEMENT_DOCS, type AgreementDoc } from '../domain/agreement'

export const SETTINGS_PATH = '/subpkg/mine/settings'
export const AGREEMENT_PATH = '/subpkg/mine/agreement'
export const ABOUT_PATH = '/subpkg/mine/about'

export function buildAgreementUrl(doc: AgreementDoc | 'TRADE_AGREEMENT'): string {
  return `${AGREEMENT_PATH}?doc=${parseAgreementDoc(doc)}`
}

// An unknown or missing document opens the privacy policy, as on the board.
export function parseAgreementDoc(value: unknown): AgreementDoc {
  // 旧通知和深链仍能打开合并后的用户协议。
  if (value === 'TRADE_AGREEMENT') return 'USER_AGREEMENT'
  return typeof value === 'string' && (AGREEMENT_DOCS as readonly string[]).includes(value)
    ? value as AgreementDoc
    : 'PRIVACY_POLICY'
}
