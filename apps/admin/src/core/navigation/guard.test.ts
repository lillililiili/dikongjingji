import { describe, expect, it, vi } from 'vitest'
import type { RouteLocationNormalized } from 'vue-router'

import {
  createAuthGuard,
  loginRedirectFor,
  resolvePostLoginRedirect,
  safeRedirect,
  type GuardSession,
} from './guard'

function route(fullPath: string, meta: RouteLocationNormalized['meta'] = {}, query = {}): RouteLocationNormalized {
  const path = fullPath.split('?')[0] ?? fullPath
  return { fullPath, path, meta, query, params: {}, hash: '', name: undefined, matched: [], redirectedFrom: undefined }
}

function session(options: { token: boolean, account: boolean, roles?: string[] }): GuardSession & {
  ensureAccount: ReturnType<typeof vi.fn>
} {
  return {
    hasToken: () => options.token,
    ensureAccount: vi.fn(async () => options.account),
    roles: options.roles ?? [],
  }
}

describe('路由守卫', () => {
  it('没登录去登录页，带上原来要去的页面', async () => {
    const guard = createAuthGuard(session({ token: false, account: false }))

    await expect(guard(route('/organizations?type=PROVIDER'))).resolves.toEqual({
      path: '/login',
      query: { redirect: '/organizations?type=PROVIDER' },
    })
    await expect(guard(route('/'))).resolves.toEqual({ path: '/login', query: {} })
  })

  it('有令牌但读资料失败（令牌失效、没有运营端角色）也去登录页', async () => {
    const guard = createAuthGuard(session({ token: true, account: false }))

    await expect(guard(route('/cities'))).resolves.toMatchObject({ path: '/login' })
  })

  it('登录页公开；已登录再去登录页回到 redirect 指的站内页面', async () => {
    expect(await createAuthGuard(session({ token: false, account: false }))(
      route('/login', { public: true }))).toBe(true)
    const signedIn = createAuthGuard(session({ token: true, account: true, roles: ['PLATFORM_OPERATOR'] }))
    await expect(signedIn(route('/login', { public: true }, { redirect: '/cities' }))).resolves.toBe('/cities')
    await expect(signedIn(route('/login', { public: true }, { redirect: '//evil.example' }))).resolves.toBe('/')
  })

  it('角色不对去无权限页，角色对放行，不写角色的页面只要登录', async () => {
    const support = createAuthGuard(session({ token: true, account: true, roles: ['PLATFORM_SUPPORT'] }))

    await expect(support(route('/cities', { roles: ['PLATFORM_OPERATOR'] }))).resolves.toEqual({
      name: 'forbidden',
      query: { from: '/cities' },
    })
    await expect(support(route('/feedback', { roles: ['PLATFORM_SUPPORT'] }))).resolves.toBe(true)
    await expect(support(route('/'))).resolves.toBe(true)
  })

  it('只接受站内的业务回跳地址，排除外链、登录页与无权限页', () => {
    expect(safeRedirect('/organizations/1')).toBe('/organizations/1')
    expect(safeRedirect('/forbidden?from=%2Fworkbench%2Fvenues')).toBe('/')
    expect(safeRedirect('/login?redirect=%2Fcities')).toBe('/')
    expect(safeRedirect('/signup')).toBe('/')
    expect(safeRedirect('https://evil.example')).toBe('/')
    expect(safeRedirect('//evil.example')).toBe('/')
    expect(safeRedirect(['/a'])).toBe('/')
  })

  it('跨角色重新登录（例如服务商过期后换平台运营登录）时自动回首页，不跳无权限页', () => {
    const resolveRoute = (fullPath: string) => {
      if (fullPath.startsWith('/workbench/')) {
        return { name: 'workbench-venues', meta: { roles: ['PROVIDER_OPERATOR'] } }
      }
      if (fullPath.startsWith('/cities')) {
        return { name: 'cities', meta: { roles: ['PLATFORM_OPERATOR'] } }
      }
      return { name: 'home', meta: {} }
    }

    expect(resolvePostLoginRedirect(resolveRoute, '/workbench/venues', ['PLATFORM_OPERATOR'])).toBe('/')
    expect(resolvePostLoginRedirect(resolveRoute, '/cities', ['PLATFORM_OPERATOR'])).toBe('/cities')
    expect(resolvePostLoginRedirect(resolveRoute, '/cities', ['PROVIDER_OPERATOR'])).toBe('/')
  })
})

describe('续不了期时回登录页', () => {
  it('保留原来的业务页面（含查询参数），无权限页与首页不记入 redirect；已在公开页时不动', () => {
    expect(loginRedirectFor(route('/platform/reconciliation?date=2026-11-20'))).toEqual({
      path: '/login',
      query: { redirect: '/platform/reconciliation?date=2026-11-20' },
    })
    expect(loginRedirectFor({ ...route('/forbidden'), name: 'forbidden' })).toEqual({
      path: '/login',
      query: {},
    })
    expect(loginRedirectFor(route('/'))).toEqual({
      path: '/login',
      query: {},
    })
    expect(loginRedirectFor(route('/login', { public: true }))).toBeNull()
  })
})
