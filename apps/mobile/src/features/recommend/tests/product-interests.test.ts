import { describe, expect, it } from 'vitest'
import { createProductInterests } from '../application/product-interests'

const day = 86_400_000
const id = (n: number) => 'ab000000-0000-4000-8000-' + String(n).padStart(12, '0')

function setup() {
  let raw = ''
  let owner: string | null = 'a'
  let time = day
  const history = createProductInterests({
    read: () => raw,
    write: value => { raw = value },
    owner: () => owner,
    now: () => time,
  })
  return { history, raw: () => raw, login: (who: string | null) => { owner = who }, advance: (days: number) => { time += days * day } }
}

describe('猜你喜欢的本机兴趣', () => {
  it('按账号隔离，游客和账号已变更的迟到请求不写入', () => {
    const { history, login } = setup()
    history.record('a', 'viewed', [id(1)])
    login('b')
    history.record('a', 'searched', [id(2)])
    expect(history.snapshot()).toEqual({ owner: 'b', viewed: [], searched: [] })
    login(null)
    history.record(null, 'viewed', [id(3)])
    expect(history.snapshot()).toBeNull()
    login('a')
    expect(history.snapshot()).toEqual({ owner: 'a', viewed: [id(1)], searched: [] })
  })

  it('最多保存近14天的20个浏览和12个搜索结果编号，去重并把最近的放在前面', () => {
    const { history, advance, raw } = setup()
    history.record('a', 'viewed', Array.from({ length: 24 }, (_, index) => id(index)))
    history.record('a', 'searched', ['原始搜索词', ...Array.from({ length: 18 }, (_, index) => id(index))])
    advance(1)
    history.record('a', 'viewed', [id(5), id(5)])
    const snapshot = history.snapshot()!
    expect(snapshot.viewed).toHaveLength(20)
    expect(snapshot.viewed.slice(0, 2)).toEqual([id(5), id(0)])
    expect(snapshot.searched).toHaveLength(12)
    expect(raw()).not.toContain('原始搜索词')
    advance(13)
    expect(history.snapshot()).toEqual({ owner: 'a', viewed: [id(5)], searched: [] })
  })

  it('关闭后清空且停止记录，重新开启不恢复旧记录', () => {
    const { history, raw } = setup()
    history.record('a', 'viewed', [id(1)])
    history.setEnabled(false)
    history.record('a', 'searched', [id(2)])
    expect(history.snapshot()).toBeNull()
    expect(raw()).not.toContain(id(1))
    history.setEnabled(true)
    expect(history.snapshot()).toEqual({ owner: 'a', viewed: [], searched: [] })
  })

  it('无法访问本机存储时按游客处理，不影响商品列表和详情', () => {
    const denied = () => { throw new Error('storage blocked') }
    const history = createProductInterests({ owner: denied, read: denied, write: denied, now: Date.now })
    expect(history.owner()).toBeNull()
    expect(history.snapshot()).toBeNull()
    expect(() => history.record('a', 'viewed', [id(1)])).not.toThrow()
  })
})
