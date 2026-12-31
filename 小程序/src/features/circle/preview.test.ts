import { beforeEach, describe, expect, it } from 'vitest'
import { circle, draftPost, filterPosts, invite, me, sendLocal, toggle, type Person, type Post } from './preview'

const pilot: Person = { ...me, id: 'p', name: '飞手', pilot: true, gear: '长焦' }
const sample: Post = { id: 's', city: '东营', kind: '找项目', title: '活动航拍', body: '周末', author: pilot, image: '' }
beforeEach(() => {
  circle.posts = [sample, { ...sample, id: 'j', city: '济南', kind: '飞友分享', author: me }]
  circle.chats = []
  circle.invitations = []
  circle.following = []
})

describe('circle preview interactions', () => {
  it('combines area, category, search and following without mutating the feed', () => {
    expect(filterPosts(circle.posts, '东营', '全部', '长焦', '关注')).toHaveLength(0)
    toggle(circle.following, 'p')
    expect(filterPosts(circle.posts, '东营', '找项目', ' 长焦 ', '关注')).toEqual([sample])
    expect(filterPosts(circle.posts, '济南', '全部', '', '关注')).toHaveLength(0)
    toggle(circle.following, 'p')
    expect(circle.following).toHaveLength(0)
    expect(circle.posts).toHaveLength(2)
  })

  it('requires title and body and assigns local posts to the preview author', () => {
    expect(draftPost({ ...sample, title: ' ' })).toBeUndefined()
    expect(draftPost({ ...sample, body: '' })).toBeUndefined()
    const id = draftPost(sample)
    expect(circle.posts[0]).toMatchObject({ id, author: me })
  })

  it('keeps simulated conversations separate and ignores empty or self messages', () => {
    sendLocal(me, 'test')
    sendLocal(pilot, '  ')
    expect(circle.chats).toHaveLength(0)
    sendLocal(pilot, 'one')
    sendLocal({ ...pilot, id: 'p2' }, 'two')
    sendLocal(pilot, 'three')
    expect(circle.chats.map(c => c.messages)).toEqual([['one', 'three'], ['two']])
  })

  it('requires an eligible pilot, rejects duplicates, and permits a new invitation after withdrawal', () => {
    const data = { pilot, time: '2027-01-01', task: '航拍', place: '东营', withdrawn: false }
    expect(invite({ ...data, pilot: me })).toBe(false)
    expect(invite({ ...data, place: ' ' })).toBe(false)
    expect(invite(data)).toBe(true)
    expect(invite(data)).toBe(false)
    circle.invitations[0].withdrawn = true
    expect(invite(data)).toBe(true)
    expect(circle.invitations.map(i => i.withdrawn)).toEqual([false, true])
  })
})
