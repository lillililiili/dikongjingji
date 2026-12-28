import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { configureCustomerManifest, verifyScanModules } from './customer-native.mjs'

const source = new URL('../src/manifest.json', import.meta.url)
const build = (features, env, signingRelease = true) => configureCustomerManifest(JSON.parse(readFileSync(source, 'utf8')), features, env, signingRelease)['app-plus']
const android = { APP_NATIVE_TARGET: 'android', APP_NATIVE_AMAP_ANDROID_KEY: '1'.repeat(32) }
const ios = { APP_NATIVE_TARGET: 'ios', APP_NATIVE_AMAP_IOS_KEY: '2'.repeat(32) }
const payment = { APP_NATIVE_WECHAT_APP_ID: 'wx1111111111111111', APP_NATIVE_WECHAT_UNIVERSAL_LINK: 'https://wx.example.test/pay/' }

test('the Android customer build and native manifest use the registered AMap package', () => {
  const packageName = 'com.baigongzhihui.app'
  const native = readFileSync(new URL('../src/AndroidManifest.xml', import.meta.url), 'utf8')
  assert.equal(build({}, android).distribute.android.packagename, packageName)
  assert.equal(native.match(/<manifest\b[^>]*\bpackage="([^"]+)"/)?.[1], packageName)
})

test('video playback is available in the customer shell even without payment or push', () => {
  for (const config of [build({}, android), build({}, ios), build({ PLACES: true }, android, false)]) {
    assert.deepEqual(config.modules.VideoPlayer, {})
  }
})

test('the scanner requires both native photo selection and QR scanning in the compiled App-Plus manifest', () => {
  const config = build({ PLACES: true, MALL: true }, android, false)
  assert.doesNotThrow(() => verifyScanModules({ permissions: config.modules }))
  for (const name of ['Camera', 'Barcode']) {
    const permissions = { ...config.modules }
    delete permissions[name]
    assert.throws(() => verifyScanModules({ permissions }), new RegExp(name))
  }
  assert.throws(() => verifyScanModules({}), /Camera/)
})

test('an Android map-only build replaces the development key without requiring payment or iOS inputs', () => {
  const { modules, distribute: { sdkConfigs } } = build({}, android)
  assert.equal(sdkConfigs.maps.amap.appkey_android, android.APP_NATIVE_AMAP_ANDROID_KEY)
  assert.deepEqual(sdkConfigs.geolocation.amap, { __platform__: ['android'], ...sdkConfigs.maps.amap })
  assert.equal(sdkConfigs.maps.amap.appkey_ios, undefined)
  assert.equal(modules.Payment, undefined)
  assert.equal(modules.Push, undefined)
})

test('an Android payment build does not need an iOS Universal Link', () => {
  const result = build({ TRADE: true }, { ...android, APP_NATIVE_WECHAT_APP_ID: payment.APP_NATIVE_WECHAT_APP_ID })
  assert.deepEqual(result.modules.Payment, {})
  assert.deepEqual(result.distribute.sdkConfigs.payment.weixin, { __platform__: ['android'], appid: payment.APP_NATIVE_WECHAT_APP_ID })
})

test('a channel-only verification can use system location until the signing map keys are available', () => {
  const { modules, distribute: { sdkConfigs } } = build({ TRADE: true, SYSTEM_NOTICE: true }, {
    APP_NATIVE_TARGET: 'android', APP_NATIVE_WECHAT_APP_ID: payment.APP_NATIVE_WECHAT_APP_ID,
  }, false)
  assert.deepEqual(modules.Payment, {})
  assert.deepEqual(modules.Push, {})
  assert.equal(modules.Maps, undefined)
  assert.equal(sdkConfigs.maps, undefined)
  assert.deepEqual(sdkConfigs.geolocation, { system: { __platform__: ['android'] } })
  assert.throws(() => build({ PLACES: true }, { APP_NATIVE_TARGET: 'android' }, false), /APP_NATIVE_AMAP_ANDROID_KEY/)
})

test('both-platform release includes the native offline push SDK, payment return domain and SDK keys', () => {
  const { modules, distribute } = build({ TRADE: true, SYSTEM_NOTICE: true }, {
    ...android, ...ios, ...payment, APP_NATIVE_TARGET: 'both', NOTIFICATION_PUSH_GETUI_MASTER_SECRET: 'server-only-sentinel',
  })
  assert.deepEqual(modules.Push, {})
  assert.deepEqual(distribute.sdkConfigs.push.unipush, { version: '2', offline: true })
  assert.deepEqual(distribute.ios.capabilities.entitlements['com.apple.developer.associated-domains'], ['applinks:wx.example.test'])
  assert.equal(distribute.sdkConfigs.payment.weixin.UniversalLinks, payment.APP_NATIVE_WECHAT_UNIVERSAL_LINK)
  assert.deepEqual(distribute.sdkConfigs.maps.amap, { appkey_android: android.APP_NATIVE_AMAP_ANDROID_KEY, appkey_ios: ios.APP_NATIVE_AMAP_IOS_KEY })
  assert.ok(!JSON.stringify(distribute).includes('server-only-sentinel'))
})

test('APP_NATIVE_PUSH_VERSION=1 selects uni-push 1.0 without a version field', () => {
  const { modules, distribute } = build({ SYSTEM_NOTICE: true }, { APP_NATIVE_TARGET: 'android', APP_NATIVE_PUSH_VERSION: '1' }, false)
  assert.deepEqual(modules.Push, {})
  assert.deepEqual(distribute.sdkConfigs.push.unipush, { offline: true })
  assert.throws(() => build({ SYSTEM_NOTICE: true }, { APP_NATIVE_TARGET: 'android', APP_NATIVE_PUSH_VERSION: '3' }, false), /APP_NATIVE_PUSH_VERSION/)
})

test('rejects missing SDK inputs, a development map key and malformed iOS return links', () => {
  assert.throws(() => build({}, { APP_NATIVE_TARGET: 'android' }), /APP_NATIVE_AMAP_ANDROID_KEY/)
  const developmentKey = JSON.parse(readFileSync(source, 'utf8'))['app-plus'].distribute.sdkConfigs.maps.amap.appkey_android
  assert.throws(() => build({}, { ...android, APP_NATIVE_AMAP_ANDROID_KEY: developmentKey }), /development Android map key/)
  assert.throws(() => build({ TRADE: true }, ios), /APP_NATIVE_WECHAT_APP_ID/)
  assert.throws(() => build({ TRADE: true }, { ...ios, APP_NATIVE_WECHAT_APP_ID: payment.APP_NATIVE_WECHAT_APP_ID }), /APP_NATIVE_WECHAT_UNIVERSAL_LINK/)
  assert.throws(() => build({ TRADE: true }, { ...ios, ...payment, APP_NATIVE_WECHAT_UNIVERSAL_LINK: 'http://wx.example.test/pay/' }), /HTTPS/)
})
