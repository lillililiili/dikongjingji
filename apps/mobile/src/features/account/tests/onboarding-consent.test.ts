import { afterEach, describe, expect, it, vi } from 'vitest'

import { hasPrivacyConsent, recordPrivacyConsent } from '../application/onboarding-consent'

const versions = { userAgreementVersion: 'U1', privacyPolicyVersion: 'P1', childPrivacyRulesVersion: 'C1' }
const now = new Date('2026-01-01T00:00:00Z')

function storage() {
  const values = new Map<string, unknown>()
  vi.stubGlobal('uni', { getStorageSync: (key: string) => values.get(key), setStorageSync: values.set.bind(values) })
  return values
}

afterEach(() => { vi.unstubAllGlobals() })

describe('首启同意记录', () => {
  it('只承认带时间及完整三份版本的记录，保留旧时间戳但不据此跳过首启', () => {
    const values = storage()
    values.set('account.privacyConsentAt', now.toISOString())
    expect(hasPrivacyConsent()).toBe(false)
    expect(recordPrivacyConsent(versions, now)).toBe(true)
    expect(values.get('account.privacyConsent.v2')).toEqual({ ...versions, acceptedAt: now.toISOString() })
    expect(hasPrivacyConsent()).toBe(true)
    expect(values.get('account.privacyConsentAt')).toBe(now.toISOString())
  })

  it.each(Object.keys(versions))('版本缺失不写入、不接受残缺的本地记录 %s', key => {
    const values = storage()
    const invalid = { ...versions, [key]: '  ' }
    expect(recordPrivacyConsent(invalid, now)).toBe(false)
    expect(values.size).toBe(0)
    values.set('account.privacyConsent.v2', { ...invalid, acceptedAt: now.toISOString() })
    expect(hasPrivacyConsent()).toBe(false)
  })

  it('写入失败、静默丢弃或读回旧版本均不放行', () => {
    const write = vi.fn()
    vi.stubGlobal('uni', { setStorageSync: write, getStorageSync: () => ({ ...versions, acceptedAt: now.toISOString() }) })
    expect(recordPrivacyConsent({ ...versions, privacyPolicyVersion: 'P2' }, now)).toBe(false)
    write.mockImplementation(() => { throw new Error('设备存储不可用') })
    expect(recordPrivacyConsent(versions, now)).toBe(false)
  })
})
