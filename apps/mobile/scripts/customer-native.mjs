import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { cp } from 'node:fs/promises'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { mobileRoot } from './release-flags.mjs'

function required(env, name) {
  const value = env[name]?.trim()
  if (!value) throw new Error(`Set ${name} for this customer App build.`)
  return value
}

// The camera and album share Camera. The QR reader needs its own Barcode module.
export function verifyScanModules(compiled) {
  for (const name of ['Camera', 'Barcode']) {
    if (!Object.hasOwn(compiled.permissions ?? {}, name)) {
      throw new Error(`Customer App-Plus build is missing the ${name} module.`)
    }
  }
}

// Only SDK identifiers intended for the client are copied from the signing environment.
export function configureCustomerManifest(manifest, features, env, signingRelease = true) {
  const target = env.APP_NATIVE_TARGET ?? 'both'
  if (!['android', 'ios', 'both'].includes(target)) throw new Error('APP_NATIVE_TARGET must be android, ios or both.')
  const platforms = target === 'both' ? ['android', 'ios'] : [target]
  const { modules, distribute } = manifest['app-plus']
  const sdk = distribute.sdkConfigs
  const developmentAndroidKey = sdk.maps.amap.appkey_android
  if (signingRelease || features.PLACES) {
    const mapKeys = {}
    for (const platform of platforms) {
      const name = `APP_NATIVE_AMAP_${platform.toUpperCase()}_KEY`
      const key = required(env, name)
      if (key === developmentAndroidKey) throw new Error(`${name} matches the development Android map key.`)
      mapKeys[`appkey_${platform}`] = key
    }
    sdk.maps.amap = mapKeys
    sdk.geolocation.amap = { __platform__: platforms, ...mapKeys }
  } else {
    // A payment/push-only verification can use the existing city address list. A signed
    // release also exposes inspection's native location picker even with PLACES closed.
    delete modules.Maps
    delete sdk.maps
    delete sdk.geolocation.amap
    sdk.geolocation.system = { __platform__: platforms }
  }

  if (features.TRADE) {
    modules.Payment = {}
    const weixin = { __platform__: platforms, appid: required(env, 'APP_NATIVE_WECHAT_APP_ID') }
    if (platforms.includes('ios')) {
      const link = required(env, 'APP_NATIVE_WECHAT_UNIVERSAL_LINK')
      const url = URL.canParse(link) ? new URL(link) : null
      if (!url || url.protocol !== 'https:' || url.username || url.password || /[?#\\\s]/.test(link)) {
        throw new Error('APP_NATIVE_WECHAT_UNIVERSAL_LINK must be an HTTPS URL without credentials, query or fragment.')
      }
      weixin.UniversalLinks = link
      const capabilities = distribute.ios.capabilities ??= {}
      const entitlements = capabilities.entitlements ??= {}
      const associated = 'com.apple.developer.associated-domains'
      entitlements[associated] = [...new Set([...(entitlements[associated] ?? []), `applinks:${url.hostname}`])]
    }
    sdk.payment = { ...sdk.payment, weixin }
  }
  if (features.SYSTEM_NOTICE) {
    modules.Push = {}
    // uni-push 2.0 is the default. APP_NATIVE_PUSH_VERSION=1 selects the old uni-push 1.0 (the
    // developer's own Getui application, pushed to from the backend's Getui adapter); HBuilderX
    // writes that selection without a version field.
    const pushVersion = env.APP_NATIVE_PUSH_VERSION?.trim() || '2'
    if (!['1', '2'].includes(pushVersion)) throw new Error('APP_NATIVE_PUSH_VERSION must be 1 or 2.')
    sdk.push = { unipush: pushVersion === '1' ? { offline: true } : { version: '2', offline: true } }
  }
  return manifest
}

// uni reads manifest.json before Vite loads its plugins. Each compile has its own input
// tree so the SDK selection reaches both the JS compiler and the 5+ packager manifest.
export async function buildCustomerNative(uniCli, features, outputPath, signingRelease) {
  const source = join(mobileRoot, 'src')
  const manifest = configureCustomerManifest(JSON.parse(readFileSync(join(source, 'manifest.json'), 'utf8')), features, process.env, signingRelease)
  // Keep the same depth as src so relative imports from the workspace packages still resolve.
  const input = mkdtempSync(join(mobileRoot, '.customer-native-'))
  try {
    await cp(source, input, { recursive: true })
    writeFileSync(join(input, 'manifest.json'), JSON.stringify(manifest, null, 2))
    const result = spawnSync(process.execPath, [uniCli, 'build', '-p', 'app'], {
      cwd: mobileRoot,
      stdio: 'inherit',
      env: {
        ...process.env,
        UNI_INPUT_DIR: input,
        UNI_OUTPUT_DIR: outputPath,
        VITE_NATIVE_PUSH_ENABLED: String(Object.hasOwn(manifest['app-plus'].modules, 'Push')),
      },
    })
    if (result.error) throw result.error
    if (result.status !== 0) throw new Error('Customer App-Plus build failed.')
    const compiled = JSON.parse(readFileSync(join(outputPath, 'manifest.json'), 'utf8'))
    if (features.PLACES) verifyScanModules(compiled)
    const expected = manifest['app-plus'].distribute
    for (const [name, config] of Object.entries(expected.sdkConfigs)) {
      if (!isDeepStrictEqual(compiled.plus.distribute.plugins[name], config)) {
        throw new Error(`Compiled App-Plus SDK configuration disagrees with the build input: ${name}.`)
      }
    }
    // App-Plus <video> needs the native player even when system notifications and payments are off.
    if (!Object.hasOwn(compiled.permissions, 'VideoPlayer')) {
      throw new Error('Customer App-Plus build is missing the VideoPlayer module.')
    }
    for (const name of ['Maps', 'Payment', 'Push']) {
      if (Object.hasOwn(compiled.permissions, name) !== Object.hasOwn(manifest['app-plus'].modules, name)) {
        throw new Error(`Unexpected compiled ${name} module selection.`)
      }
    }
    if (!isDeepStrictEqual(compiled.plus.distribute.apple?.capabilities, expected.ios.capabilities)) {
      throw new Error('Compiled iOS capabilities disagree with the build input.')
    }
    return manifest
  } finally {
    rmSync(input, { recursive: true, force: true })
  }
}
