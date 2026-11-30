/** 本地开发默认连接开发适配器；正式构建须在对应服务验收后逐项开放。 */
function enabled(setting: string | undefined): boolean {
  return setting === undefined ? import.meta.env.DEV : setting === 'true'
}

export const organizationSignupEnabled = enabled(import.meta.env.VITE_ADMIN_ORGANIZATION_SIGNUP_ENABLED)
export const liveStreamingEnabled = enabled(import.meta.env.VITE_ADMIN_LIVE_STREAM_ENABLED)
