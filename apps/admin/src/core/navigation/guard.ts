import type {
  RouteLocationNormalized,
  RouteLocationNormalizedLoaded,
  RouteLocationRaw,
  RouteRecordNameGeneric,
} from 'vue-router'

import { hasAnyRole } from '@/core/auth/roles'

export interface GuardSession {
  hasToken(): boolean
  ensureAccount(): Promise<boolean>
  readonly roles: readonly string[]
}

export interface ResolvedRedirectRoute {
  name?: RouteRecordNameGeneric | null
  meta: { public?: boolean, roles?: readonly string[] }
  matched?: ReadonlyArray<{ meta: { roles?: readonly string[] } }>
}

export type RedirectRouteResolver = (fullPath: string) => ResolvedRedirectRoute

export const LOGIN_PATH = '/login'
export const HOME_PATH = '/'
export const FORBIDDEN_NAME = 'forbidden'
const BLOCKED_REDIRECT_PATHS = new Set(['/login', '/signup', '/forbidden'])

/** 登录后回到原来要去的页面；只接受站内业务路径，排除外链及登录/无权限页自身。 */
export function safeRedirect(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')) {
    return HOME_PATH
  }
  const pathname = (value.split(/[?#]/)[0] ?? '').replace(/\/+$/, '') || '/'
  if (BLOCKED_REDIRECT_PATHS.has(pathname)) {
    return HOME_PATH
  }
  return value
}

/**
 * 登录后回跳校验：如果 URL 里残留了上一个角色（如服务商工作台 /workbench/...）的 redirect，
 * 而本次登录的是平台运营（或反之），当前账号无权访问该 redirect 时直接回首页，避免刚登录就落到“没有权限”页。
 */
export function resolvePostLoginRedirect(
  resolveRoute: RedirectRouteResolver | undefined,
  rawRedirect: unknown,
  accountRoles: readonly string[],
): string {
  const target = safeRedirect(rawRedirect)
  if (target === HOME_PATH || !resolveRoute) return target
  const resolved = resolveRoute(target)
  if (
    resolved.name === FORBIDDEN_NAME
    || resolved.name === 'not-found'
    || resolved.meta.public
  ) {
    return HOME_PATH
  }
  const records = resolved.matched && resolved.matched.length > 0 ? resolved.matched : [resolved]
  const permitted = records.every((record) => hasAnyRole(accountRoles, record.meta.roles))
    && hasAnyRole(accountRoles, resolved.meta.roles)
  return permitted ? target : HOME_PATH
}

function isNonRecoverableRoute(route: Pick<RouteLocationNormalizedLoaded, 'fullPath' | 'name'>): boolean {
  return route.fullPath === HOME_PATH || route.name === FORBIDDEN_NAME || route.name === 'not-found'
}

/**
 * 路由守卫：
 * - 登录页公开；已登录再去登录页直接回首页（或当前角色有权限访问的 redirect 页）。
 * - 其余页面要登录：没令牌或令牌失效（读 /auth/me 失败）去登录页并带上 redirect。
 * - 页面 meta.roles 写了角色的，账号没有其中任一个时去“无权限”页。
 */
export function createAuthGuard(session: GuardSession, resolveRoute?: RedirectRouteResolver) {
  return async (to: RouteLocationNormalized): Promise<true | RouteLocationRaw> => {
    if (to.meta.public) {
      if (to.path === LOGIN_PATH && session.hasToken() && await session.ensureAccount()) {
        return resolvePostLoginRedirect(resolveRoute, to.query.redirect, session.roles)
      }
      return true
    }
    if (!session.hasToken() || !(await session.ensureAccount())) {
      return { path: LOGIN_PATH, query: isNonRecoverableRoute(to) ? {} : { redirect: to.fullPath } }
    }
    if (!hasAnyRole(session.roles, to.meta.roles)) {
      return { name: FORBIDDEN_NAME, query: { from: to.fullPath } }
    }
    return true
  }
}

/**
 * 登录失效（401 且刷新令牌续不了期）时去哪：在登录页等公开页就不动；否则去登录页，redirect 记住原来的业务页面，
 * 重新登录后若角色匹配则回到这里，切换了其他角色账号则自动回首页。
 */
export function loginRedirectFor(current: RouteLocationNormalizedLoaded): RouteLocationRaw | null {
  if (current.meta.public) return null
  return {
    path: LOGIN_PATH,
    query: isNonRecoverableRoute(current) ? {} : { redirect: current.fullPath },
  }
}
