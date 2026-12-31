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
    vi.stubEnv('VITE_CREW_ENABLED', setting)
    vi.stubEnv('VITE_CIRCLE_ENABLED', setting)
    vi.stubEnv('VITE_PARTNERS_ENABLED', setting)
    const { partnersModule } = await import('@/features/partners/partners-module')
    expect(partnersModule.menu.length).toBe(enabled ? 2 : 0)
    expect(partnersModule.routes.length).toBe(enabled ? 2 : 0)
    const { contentModule } = await import('@/features/content/content-module')
    expect(contentModule.menu.some(item => item.path === '/content/circle')).toBe(enabled)
    expect(contentModule.routes.some(item => item.path === '/content/circle')).toBe(enabled)
    const { organizationSignupEnabled, crewEnabled } = await import('./external-services')
    expect(crewEnabled).toBe(enabled)
    const { adminRoutes, SIGNUP_PATH } = await import('@/core/navigation/router')
    expect(organizationSignupEnabled).toBe(enabled)
    const signup = adminRoutes([]).find(route => route.path === SIGNUP_PATH)
    if (enabled) {
      expect(signup?.component).toBeTypeOf('function')
      expect(signup?.meta?.public).toBe(true)
    } else {
      expect(signup?.redirect).toBe('/login')
    }
  })
})
