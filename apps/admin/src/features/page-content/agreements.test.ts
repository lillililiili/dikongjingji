import { describe, expect, it } from 'vitest'
import { mergeUserAgreement, writableAgreementTypes } from './agreements'

describe('新版用户协议', () => {
  it('只合并到新草稿，原文不变且不重复追加同一章节', () => {
    const scope = { title: '适用范围', body: '账号和平台服务' }
    const trade = { title: '交易规则', body: '取消及售后' }
    const user = { title: '用户协议', sections: [scope] }
    const draft = mergeUserAgreement(user, [trade])
    expect(draft).toEqual({ doc: 'USER_AGREEMENT', title: user.title, version: '', effectiveOn: null,
      revision: 0, sections: [scope, trade] })
    expect(mergeUserAgreement(draft, [trade]).sections).toHaveLength(2)
    expect(draft.sections[0]).not.toBe(scope)
    expect(draft.sections[1]).not.toBe(trade)
    expect(writableAgreementTypes).not.toHaveProperty('TRADE_AGREEMENT')
  })
})
