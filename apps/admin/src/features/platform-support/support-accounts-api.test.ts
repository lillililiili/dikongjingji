import { describe, expect, it } from 'vitest'
import { draftError } from './support-accounts-api'

const valid = { loginName: 'desk-01', displayName: '客服一组', password: 'A-valid-fixture-32' }

describe('客服账号表单', () => {
  it('接受符合平台口令规则的账号', () => {
    expect(draftError(valid)).toBe('')
    expect(draftError({ ...valid, password: 'abc12345678!' })).toBe('')
  })

  it('提示登录名、显示名和口令的具体问题', () => {
    expect(draftError({ ...valid, loginName: 'A' })).toContain('登录名')
    expect(draftError({ ...valid, displayName: '　' })).toContain('显示名')
    for (const password of ['short', 'desk-01-Strongly-45', '中文口令Pass123456789!', 'ABCabcABCabc', 'abc 123456789!']) {
      expect(draftError({ ...valid, password })).toContain('口令')
    }
  })
})
