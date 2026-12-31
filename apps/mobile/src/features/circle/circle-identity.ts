import { computed, ref, shallowRef, watch } from 'vue'
import { publicRequest } from '../inspection/data/service-flow/uni-booking-http-client'
import {
  getBookingAuthContext, onBookingSessionChanged, sameBookingRequestOwner,
} from '../inspection/application/service-flow/booking-auth-context'
import { CIRCLE_LINK_PREVIEW_ENABLED, CIRCLE_PREVIEW_ENABLED } from './application/circle-preview'

declare const __PILOT_CLIENT__: boolean
export const pilot = typeof __PILOT_CLIENT__ !== 'undefined' && __PILOT_CLIENT__
export const linkEnabled = CIRCLE_PREVIEW_ENABLED && CIRCLE_LINK_PREVIEW_ENABLED
export const token = () => getBookingAuthContext().getAccessToken()

export interface Account {
  name: string
  isPilot: boolean
  linked: boolean
  authorized: boolean
  link?: { id: string; expiresAt: string; customerName?: string }
  linkId?: string
  grantId?: string
  customerName?: string
}
export interface LinkResult { ok: boolean; id?: string; code?: string; expiresAt?: string }
export type LinkAction = 'CODE' | 'ACCEPT' | 'CONFIRM' | 'REJECT' | 'UNLINK'

// The selection belongs to one login and this running App instance only.
// Reopening the App never silently starts a conversation as a different person.
type Selection = { owner: string; grant: string }
const selected = shallowRef<Selection>()
export const identityVersion = ref(0)
export const personal = computed(() => !!selected.value)
export const identityBlocked = ref(false)
export const identityError = ref(false)
let checkId = 0
let pending: Promise<boolean> | undefined
let lastLogin: string | null | undefined
function reset(selection?: Selection) {
  ++checkId
  pending = undefined
  selected.value = selection
  identityVersion.value++
  identityBlocked.value = identityError.value = false
}

function changed(before: string | null, after: string | null) {
  return before !== after && !sameBookingRequestOwner(before, after)
}
function syncLogin() {
  const active = token()
  const previous = lastLogin
  lastLogin = active
  if (previous !== undefined && changed(previous, active)) reset()
  return active
}
onBookingSessionChanged((before, after) => {
  lastLogin = after
  if (changed(before, after)) reset()
})

// A covered view does not reveal a prior conversation before a foreground check completes.
function cover() {
  ++checkId
  pending = undefined
  identityError.value = false
  identityBlocked.value = true
}
export function recheckIdentity(): Promise<boolean> {
  const auth = syncLogin()
  if (!selected.value) return Promise.resolve(true)
  if (pending) return pending
  const id = ++checkId
  const version = identityVersion.value
  identityError.value = false
  pending = publicRequest<Account>({ url:'/api/v1/circle/me', method:'GET', headers:headers(auth,true) })
    .then(account => {
      if (id !== checkId) return false
      assertOwner(auth,version)
      checkAuthorization(account)
      if (id !== checkId) return false
      identityBlocked.value = false
      return true
    }).catch(error => {
      if (id !== checkId) return false
      if ([401,403,404].includes(error?.status)) switchIdentity('',true)
      else identityBlocked.value = identityError.value = true
      return false
    }).finally(() => { if (id === checkId) pending = undefined })
  return pending
}

export function useIdentityGuard(active: () => boolean) {
  watch(active, (on, _, cleanup) => {
    if (!on) return
    const check = (enter = false) => {
      syncLogin()
      if (!personal.value) return
      if (enter) cover()
      // #ifdef H5
      if (document.hidden) return
      // #endif
      if (!identityError.value) void recheckIdentity()
    }
    check(true)
    const timer = setInterval(() => check(), 5000)
    // #ifdef H5
    const visible = () => check(true)
    const stored = (e: StorageEvent) => {
      if (!e.key || e.key === (pilot ? 'pilot' : 'inspection') + '.accessToken') syncLogin()
    }
    document.addEventListener('visibilitychange', visible)
    window.addEventListener('storage', stored)
    // #endif
    cleanup(() => {
      clearInterval(timer)
      // #ifdef H5
      document.removeEventListener('visibilitychange', visible)
      window.removeEventListener('storage', stored)
      // #endif
    })
  }, { immediate:true, flush:'sync' })
  return computed(() => active() && !identityBlocked.value)
}

export function captureOwner() {
  const auth = syncLogin()
  const version = identityVersion.value
  return () => assertOwner(auth, version)
}


export function switchIdentity(grant = '', expired = false) {
  if (!pilot || (!selected.value && !grant)) return
  const owner = token()
  if (grant && (!owner || !linkEnabled)) throw new Error('请重新登录后关联身份')
  reset(grant && owner ? { owner, grant } : undefined)
  // Drop the previous actor's view stack, including editors and private message history.
  uni.reLaunch({
    url: '/pages/circle/index',
    success: () => uni.showToast({
      title: expired ? '授权已失效，请重新选择身份' : grant ? '已切换至个人身份' : '已切回工作身份',
      icon: 'none', duration: 2400,
    }),
  })
}
export function checkAuthorization(account: Account) {
  if (selected.value && (!account.authorized || account.grantId !== selected.value.grant)) switchIdentity('', true)
}
export function handleGrantError(error: unknown, version: number) {
  if (selected.value && version === identityVersion.value && (error as { code?: string })?.code === 'CIRCLE_GRANT_INVALID') {
    switchIdentity('', true)
  }
}
export function assertOwner(auth: string | null, version: number) {
  if (changed(auth, syncLogin())) throw new Error('账号已切换，请刷新重试')
  if (version !== identityVersion.value) throw new Error('圈内身份已切换，请重新操作')
}
export function headers(auth: string | null, management = false) {
  const result: Record<string, string> = { 'X-Circle-Identity': pilot ? 'PILOT' : 'CUSTOMER' }
  if (auth) result.Authorization = 'Bearer ' + auth
  if (selected.value && !management) {
    if (!auth || (selected.value.owner !== auth && !sameBookingRequestOwner(selected.value.owner, auth))) {
      switchIdentity('', true)
      throw new Error('登录已变更，请重新选择身份')
    }
    result['X-Circle-Grant'] = selected.value.grant
  }
  return result
}
