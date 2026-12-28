import type { AgreementDoc } from '../domain/agreement'

// Line icons copied from the boards Settings and About.
export const AGREEMENT_ICONS: Record<'USER_AGREEMENT' | 'PRIVACY_POLICY' | 'CHILD_PRIVACY_RULES', string> = {
  USER_AGREEMENT: 'M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5',
  PRIVACY_POLICY: 'M6 11h12v10H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3M12 15v2',
  CHILD_PRIVACY_RULES: 'M12 9.5a3 3 0 1 0 0-6a3 3 0 1 0 0 6zM8 21v-4.5a4 4 0 0 1 8 0V21M10.5 21v-3M13.5 21v-3',
}

export const SETTINGS_RULE_DOCS: ReadonlyArray<keyof typeof AGREEMENT_ICONS & AgreementDoc> = [
  'USER_AGREEMENT',
  'PRIVACY_POLICY',
  'CHILD_PRIVACY_RULES',
]

export const SETTINGS_CHEVRON = 'M9 5l7 7-7 7'
