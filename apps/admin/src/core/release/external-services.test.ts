import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetModules()
})

describe('依赖外部服务的后台入口', () => {
  it.each([
    [false, undefined, false],
    [true, undefined, true],
    [true, 'false', false],
    [false, 'true', true],
  ] as const)('开发模式 %s、配置 %s 时开放状态为 %s', async (dev, setting, enabled) => {
    vi.stubEnv('DEV', dev)
    vi.stubEnv('VITE_ADMIN_ORGANIZATION_SIGNUP_ENABLED', setting)
    vi.stubEnv('VITE_ADMIN_LIVE_STREAM_ENABLED', setting)
    const { organizationSignupEnabled, liveStreamingEnabled } = await import('./external-services')
    const { adminRoutes, SIGNUP_PATH } = await import('@/core/navigation/router')
    expect(organizationSignupEnabled).toBe(enabled)
    expect(liveStreamingEnabled).toBe(enabled)
    const signup = adminRoutes([]).find(route => route.path === SIGNUP_PATH)
    if (enabled) {
      expect(signup?.component).toBeTypeOf('function')
      expect(signup?.meta?.public).toBe(true)
    } else {
      expect(signup?.redirect).toBe('/login')
    }
  })

  it('入驻与建流可独立启用', async () => {
    vi.stubEnv('VITE_ADMIN_ORGANIZATION_SIGNUP_ENABLED', 'true')
    vi.stubEnv('VITE_ADMIN_LIVE_STREAM_ENABLED', 'false')
    const gates = await import('./external-services')
    expect(gates.organizationSignupEnabled).toBe(true)
    expect(gates.liveStreamingEnabled).toBe(false)
  })
})
