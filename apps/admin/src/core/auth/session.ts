import { defineStore } from 'pinia'
import { computed, ref } from 'vue'

import { http } from '@/core/http'
import { ApiRequestError, errorMessage } from '@/core/http/api-error'

import { createAuthApi, type AuthApi, type CurrentAccount } from './auth-api'
import { effectiveRoles, hasAnyRole, isAdminRole } from './roles'
import { tokenStore, type TokenStore } from './token-store'

/** 登录成功但账号没有任何运营端角色（比如普通客户账号）。 */
export class NoAdminRoleError extends Error {
  constructor() {
    super('这个账号没有运营端权限，请换一个账号登录')
    this.name = 'NoAdminRoleError'
  }
}

/**
 * 登录状态：令牌在 TokenStore（内存 + sessionStorage，访问令牌过期后由接口客户端用刷新令牌续期），
 * 账号资料只放内存（刷新后由路由守卫重新读 /auth/me）。
 * 不另建账号体系，登录、资料都走身份模块已有的两个接口。
 */
export function createSessionStore(api: AuthApi, tokens: TokenStore) {
  return defineStore('session', () => {
    const account = ref<CurrentAccount | null>(null)
    const restoreError = ref('')
    const beforeLogoutListeners = new Set<(capturedAccessToken: string | null) => void>()
    const roles = computed(() => effectiveRoles(account.value))
    const signedIn = computed(() => account.value !== null && tokens.hasLogin())

    /** 访问令牌还能用，或者能用刷新令牌续期。 */
    function hasToken(): boolean {
      return tokens.hasLogin()
    }

    async function login(loginName: string, password: string): Promise<CurrentAccount> {
      const generation = tokens.generation
      const issued = await api.login(loginName, password)
      if (generation !== tokens.generation) throw new DOMException('本次登录已变更', 'AbortError')
      tokens.save(issued)
      account.value = null
      restoreError.value = ''
      return readAccount()
    }

    async function readAccount(): Promise<CurrentAccount> {
      const generation = tokens.generation
      try {
        const me = await api.me()
        if (generation !== tokens.generation) throw new DOMException('本次登录已变更', 'AbortError')
        if (!me.roles.some(isAdminRole)) throw new NoAdminRoleError()
        account.value = me
        return me
      } catch (failure) {
        if (generation === tokens.generation) handleAccountReadFailure(failure)
        throw failure
      }
    }

    /** 有令牌但还没读资料（刷新页面后）时读一次；令牌失效或没有运营端角色时清掉登录状态，返回 false。 */
    async function ensureAccount(): Promise<boolean> {
      restoreError.value = ''
      if (!hasToken()) {
        account.value = null
        return false
      }
      if (account.value) return true
      try {
        await readAccount()
        return true
      } catch {
        return false
      }
    }

    function handleAccountReadFailure(failure: unknown): void {
      if (failure instanceof NoAdminRoleError ||
          (failure instanceof ApiRequestError && [401, 403].includes(failure.status))) {
        logout()
      } else {
        restoreError.value = errorMessage(failure)
      }
    }

    /** 退出：先通知活跃采集截断本次会话，本地两个令牌立刻删掉，再请后端撤销这次登录（失败也不留登录，后端那份到期自己作废）。 */
    function logout(): void {
      restoreError.value = ''
      const capturedAccessToken = tokens.get()
      beforeLogoutListeners.forEach((listener) => {
        try {
          listener(capturedAccessToken)
        } catch {
          // Best-effort cleanup
        }
      })
      const refreshToken = tokens.refreshToken()
      tokens.clear()
      account.value = null
      if (refreshToken) void api.logout(refreshToken).catch(() => undefined)
    }

    function onBeforeLogout(listener: (capturedAccessToken: string | null) => void): () => void {
      beforeLogoutListeners.add(listener)
      return () => beforeLogoutListeners.delete(listener)
    }

    function can(required: readonly string[] | undefined): boolean {
      return hasAnyRole(roles.value, required)
    }

    return { account, roles, signedIn, login, hasToken, ensureAccount, logout, onBeforeLogout, can, restoreError }
  })
}

export const useSessionStore = createSessionStore(createAuthApi(http), tokenStore)
export type SessionStore = ReturnType<typeof useSessionStore>
