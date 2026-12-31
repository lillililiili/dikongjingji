import { reactive } from 'vue'
import { getBookingAuthContext } from '@/features/inspection/application/service-flow/booking-auth-context'

declare const __CIRCLE_PREVIEW_ROWS__: Post[]
declare const __RELEASE_PREVIEW_BUILD__: boolean
export const preview = typeof __RELEASE_PREVIEW_BUILD__ !== 'undefined' && __RELEASE_PREVIEW_BUILD__
export const kinds = ['飞友分享', '找项目', '找飞手', '找设备', '设备转让', '技术交流', '培训交流', '资源合作']
export type Person = { id: string; name: string; pilot: boolean; city: string; bio: string; skills: string[]; gear: string }
export type Post = {
  id: string; title: string; body: string; kind: string; city: string; image: string
  author: Person; budget?: string; workTime?: string
}
export type Invitation = { pilot: Person; task: string; time: string; place: string; withdrawn: boolean }
type Chat = { peer: Person; messages: string[] }
export type Application = { direction: string; area: string; topic: string }
const samples = preview ? __CIRCLE_PREVIEW_ROWS__ : []
export const me: Person = { id: 'me', name: '我的主页', pilot: false, city: '', bio: '记录飞行，结识同好', skills: [], gear: '' }
function initial() {
  return {
    posts: [...samples], likes: [] as string[], saved: [] as string[], following: [] as string[],
    comments: {} as Record<string, string[]>, chats: [] as Chat[], invitations: [] as Invitation[],
    linked: false, applications: [] as Application[], read: [] as string[],
  }
}
// Temporary UI state only. No customer, operator or pilot API writes.
export const circle = reactive(initial())
let owner: string | null | undefined
export function syncPreviewAccount() {
  if (!preview) return
  const auth = getBookingAuthContext()
  const current = auth.getAccessToken() ? auth.getPrincipalId() ?? auth.getAccessToken() : null
  if (owner !== current) Object.assign(circle, initial())
  owner = current
}

export function toggle(list: string[], id: string) {
  const pos = list.indexOf(id)
  if (pos < 0) list.push(id)
  else list.splice(pos, 1)
}

export function filterPosts(posts: Post[], city: string, kind: string, query: string, sort: string) {
  const term = query.trim().toLowerCase()
  const filtered = posts.filter(p => (!city || p.city === city) && (kind === '全部' || kind === p.kind)
    && (sort !== '关注' || circle.following.includes(p.author.id))
    && [p.title, p.body, p.author.name, p.author.gear].some(field => field?.toLowerCase().includes(term)))
  if (sort === '热门') {
    const score = (p: Post) => Number(circle.likes.includes(p.id)) + (circle.comments[p.id]?.length ?? 0)
    filtered.sort((a, b) => score(b) - score(a))
  }
  return filtered
}

export function authorFor(id: string) {
  return id === 'me' ? me : circle.posts.find(p => p.author.id === id)?.author
}

export function draftPost(post: Omit<Post, 'id' | 'author'>) {
  if (!post.title.trim() || !post.body.trim() || !kinds.includes(post.kind)) return
  const id = 'local-' + circle.posts.length
  circle.posts.unshift({ ...post, id, author: me })
  return id
}

export function sendLocal(peer: Person, message: string) {
  if (!message.trim() || peer.id === me.id) return
  const index = circle.chats.findIndex(c => c.peer.id === peer.id)
  const chat = index < 0 ? { peer, messages: [] as string[] } : circle.chats.splice(index, 1)[0]
  chat.messages.push(message.trim())
  circle.chats.unshift(chat)
}

export function invite(input: Invitation) {
  if (!input.pilot.pilot || !input.task.trim() || !input.time || !input.place.trim()) return false
  if (circle.invitations.some(i => !i.withdrawn && i.pilot.id === input.pilot.id
    && i.time === input.time && i.place === input.place && i.task === input.task)) return false
  circle.invitations.unshift({ ...input })
  return true
}

export function openCircle(page: 'post' | 'edit' | 'profile' | 'inbox' | 'chat' | 'link' | 'request' | 'work', id = '') {
  if (preview) uni.navigateTo({ url: '/pages/circle/' + page + '?id=' + encodeURIComponent(id) })
}
export function hint(title: string) {
  uni.showToast({ title, icon: 'none' })
}
