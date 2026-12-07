import { describe, expect, it } from 'vitest'
import { draftError } from './support-accounts-api'

const valid = { loginName: 'desk-01', displayName: '客服一组', password: 'A-valid-fixture-32' }

describe('客服账号表单', () => {
  it('接受符合平台密码规则的账号', () => {
    expect(draftError(valid)).toBe('')
    expect(draftError({ ...valid, password: 'abc12345678!' })).toBe('')
  })

  it('提示用户名、显示名和密码的具体问题', () => {
    expect(draftError({ ...valid, loginName: 'A' })).toContain('用户名')
    expect(draftError({ ...valid, displayName: '　' })).toContain('显示名')
    for (const password of ['short', 'desk-01-Strongly-45', '中文密码Pass123456789!', 'ABCabcABCabc', 'abc 123456789!']) {
      expect(draftError({ ...valid, password })).toContain('密码')
    }
  })
})
