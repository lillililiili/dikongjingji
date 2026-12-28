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
    history.record('a', 'engaged', [id(9)])
    login('b')
    history.record('a', 'searched', [id(2)])
    expect(history.snapshot()).toEqual({ owner: 'b', viewed: [], searched: [], engaged: [], skipped: [] })
    login(null)
    history.record(null, 'viewed', [id(3)])
    expect(history.snapshot()).toBeNull()
    login('a')
    expect(history.snapshot()).toEqual({ owner: 'a', viewed: [id(1)], searched: [], engaged: [id(9)], skipped: [] })
  })

  it('最多保存近14天的20个浏览、12个搜索和12个高意向编号，去重并把最近的放在前面', () => {
    const { history, advance, raw } = setup()
    history.record('a', 'viewed', Array.from({ length: 24 }, (_, index) => id(index)))
    history.record('a', 'searched', ['原始搜索词', ...Array.from({ length: 18 }, (_, index) => id(index))])
    history.record('a', 'engaged', Array.from({ length: 15 }, (_, index) => id(index + 100)))
    advance(1)
    history.record('a', 'viewed', [id(5), id(5)])
    const snapshot = history.snapshot()!
    expect(snapshot.viewed).toHaveLength(20)
    expect(snapshot.viewed.slice(0, 2)).toEqual([id(5), id(0)])
    expect(snapshot.searched).toHaveLength(12)
    expect(snapshot.engaged).toHaveLength(12)
    expect(raw()).not.toContain('原始搜索词')
    advance(13)
    expect(history.snapshot()).toEqual({ owner: 'a', viewed: [id(5)], searched: [], engaged: [], skipped: [] })
  })

  it('连续露面满4次未点击进入疲劳降权名单，主动点击或产生兴趣信号后立即解除', () => {
    const { history } = setup()
    for (let round = 0; round < 3; round++) {
      history.expose('a', [id(1), id(2), id(3)])
    }
    expect(history.snapshot()?.skipped).toEqual([])
    // 第 4 次前用户主动点开过 id(2)，计数清零，只有 id(1) 和 id(3) 满 4 次进 skipped
    history.clearSkipped('a', [id(2)])
    history.expose('a', [id(1), id(2), id(3)])
    expect(history.snapshot()?.skipped).toEqual([id(1), id(3)])
    // 用户后续搜到或浏览了 id(1)，疲劳降权立即解除
    history.record('a', 'searched', [id(1)])
    expect(history.snapshot()?.skipped).toEqual([id(3)])
  })

  it('关闭后清空且停止记录（含曝光计数），重新开启不恢复旧记录', () => {
    const { history, raw } = setup()
    history.record('a', 'viewed', [id(1)])
    for (let round = 0; round < 4; round++) history.expose('a', [id(2)])
    history.setEnabled(false)
    history.record('a', 'searched', [id(2)])
    history.expose('a', [id(3)])
    expect(history.snapshot()).toBeNull()
    expect(raw()).not.toContain(id(1))
    expect(raw()).not.toContain(id(2))
    history.setEnabled(true)
    expect(history.snapshot()).toEqual({ owner: 'a', viewed: [], searched: [], engaged: [], skipped: [] })
  })

  it('无法访问本机存储时按游客处理，不影响商品列表和详情', () => {
    const denied = () => { throw new Error('storage blocked') }
    const history = createProductInterests({ owner: denied, read: denied, write: denied, now: Date.now })
    expect(history.owner()).toBeNull()
    expect(history.snapshot()).toBeNull()
    expect(() => history.record('a', 'viewed', [id(1)])).not.toThrow()
    expect(() => history.expose('a', [id(1)])).not.toThrow()
    expect(() => history.clearSkipped('a', [id(1)])).not.toThrow()
  })
})
