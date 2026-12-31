import { describe, expect, it } from 'vitest'
import { codes, labels, kinds, matches, publicCount, type ManagedEntry } from './society'

describe('学会管理', () => {
  const rows: ManagedEntry[] = kinds.map((kind, i) => ({
    id: String(i), kind, role: i === 0 ? '会长' : '', name: '成员' + i, intro: '', org: '航空研究院',
    logo: '', visible: true, consent: i === 0,
  }))

  it('四类名单的服务端代码均可还原，名称、职务和单位可检索', () => {
    expect(kinds.map(k => labels[codes[k]])).toEqual(kinds)
    expect(rows.filter(row => matches(row, '会长'))).toHaveLength(1)
    expect(matches(rows[0]!, ' 研究院 ')).toBe(true)
    expect(matches(rows[2]!, '成员2')).toBe(true)
  })
  it('公示计数排除隐藏条目及未授权的个人', () => {
    expect(publicCount({members: rows})).toBe(3)
    expect(publicCount({members: rows.map(row => ({...row, visible:false}))})).toBe(0)
    expect(publicCount({members: rows.map(row => ({...row, consent:false}))})).toBe(2)
  })
})
