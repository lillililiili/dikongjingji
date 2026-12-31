// 权限管理 (board SetPerm): the App cannot change a system permission, it only reads the state and
// opens the system settings page. On H5 the browser keeps them, so the state is unknown there.
export type PermissionCode = 'location' | 'camera' | 'notify'
export type PermissionState = 'on' | 'off' | 'ask' | 'unknown'

export function readPermissionStates(): Record<PermissionCode, PermissionState> {
  const unknown: Record<PermissionCode, PermissionState> = { location: 'unknown', camera: 'unknown', notify: 'unknown' }
  try {
    const read = (uni as unknown as { getAppAuthorizeSetting?: () => Record<string, string> }).getAppAuthorizeSetting
    if (!read) return unknown
    const setting = read()
    return {
      location: toState(setting.locationAuthorized),
      camera: toState(setting.cameraAuthorized),
      notify: toState(setting.notificationAuthorized),
    }
  } catch {
    return unknown
  }
}

export function toState(value: string | undefined): PermissionState {
  if (value === 'authorized') return 'on'
  if (value === 'denied') return 'off'
  if (value === 'not determined') return 'ask'
  return 'unknown'
}

function mapScopeState(value: boolean | undefined): PermissionState {
  if (value === true) return 'on'
  if (value === false) return 'off'
  return 'ask'
}

export function mapWechatAuthSetting(
  authSetting: Record<string, boolean | undefined> = {},
  subscriptionsMainSwitch?: boolean,
): Record<PermissionCode, PermissionState> {
  const locationScope = authSetting['scope.userFuzzyLocation'] !== undefined
    ? authSetting['scope.userFuzzyLocation']
    : authSetting['scope.userLocation']
  return {
    location: mapScopeState(locationScope),
    camera: mapScopeState(authSetting['scope.camera']),
    notify: mapScopeState(subscriptionsMainSwitch),
  }
}

export function readWechatPermissionStates(): Promise<Record<PermissionCode, PermissionState>> {
  const unknown: Record<PermissionCode, PermissionState> = { location: 'unknown', camera: 'unknown', notify: 'unknown' }
  const uniGet = typeof uni === 'undefined'
    ? undefined
    : (uni as unknown as { getSetting?: (opts: { withSubscriptions?: boolean; success: (res: { authSetting?: Record<string, boolean | undefined>; subscriptionsSetting?: { mainSwitch?: boolean } }) => void; fail: () => void }) => void }).getSetting
  const wxGet = (globalThis as unknown as { wx?: { getSetting?: typeof uniGet } }).wx?.getSetting
  const getSetting = typeof uniGet === 'function' ? uniGet.bind(uni) : typeof wxGet === 'function' ? wxGet : undefined
  if (!getSetting) return Promise.resolve(unknown)

  return new Promise((resolve) => {
    try {
      getSetting({
        withSubscriptions: true,
        success: (res) => {
          resolve(mapWechatAuthSetting(res?.authSetting ?? {}, res?.subscriptionsSetting?.mainSwitch))
        },
        fail: () => resolve(unknown),
      })
    } catch {
      resolve(unknown)
    }
  })
}

/** Opens this App's page in the system settings (or WeChat's native permission sheet); false where unsupported. */
export function openSystemSettings(): boolean {
  const runtime = uni as unknown as {
    openAppAuthorizeSetting?: (options: object) => void
    openSetting?: (options: object) => void
  } | undefined
  if (typeof runtime?.openAppAuthorizeSetting === 'function') {
    try {
      runtime.openAppAuthorizeSetting({})
      return true
    } catch {
      return false
    }
  }
  if (typeof runtime?.openSetting === 'function') {
    try {
      runtime.openSetting({})
      return true
    } catch {
      return false
    }
  }
  return false
}
