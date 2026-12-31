// Offline DOM regression. Chromium exercises the feed's view layer, not Android or a packaged APK.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { chromium } from '@playwright/test'
import { compileScript, parse } from '@vue/compiler-sfc'
import ts from 'typescript'

// Offline hosts may select an installed Chrome. Otherwise Playwright uses its bundled Chromium.
function launchBrowser() {
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
  return chromium.launch(executablePath ? { executablePath } : { channel: process.env.PLAYWRIGHT_CHANNEL || undefined })
}

const read = path => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8')
const content = path => read('features/content/' + path)
const compile = source => ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText
const clip = name => 'data:video/mp4;base64,' + readFileSync(
  new URL('../src/static/videos/preview/' + name + '.mp4', import.meta.url),
).toString('base64')

async function mount(page, platform, start) {
  const source = content('presentation/video/ContentVideoFeedPage.vue')
  const { descriptor } = parse(source.replace(/<script module=[\s\S]*?<\/script>/, ''))
  const script = compileScript(descriptor, { id: 'offline-feed' })
  // In plain Chromium the uni-app <image> tag is an HTMLUnknownElement. Use the browser
  // image element to decode the actual SVG produced by LineIcon, including the play glyph.
  const icon = parse(read('shared/ui/LineIcon.vue').replace('<image', '<img')).descriptor
  const iconScript = compileScript(icon, { id: 'offline-icon', inlineTemplate: true })
  await page.setContent('<style>body{margin:0;--status-bar-height:0px}view{display:block}' +
    icon.styles[0].content + descriptor.styles[0].content +
    '.feed__media{aspect-ratio:auto!important}</style><div id="app"></div>')
  await page.addScriptTag({ path: createRequire(import.meta.url).resolve('vue/dist/vue.global.prod.js') })
  await page.evaluate(({ platform, start, modules, template, clips }) => {
    const deps = {
      vue: Vue, '@dcloudio/uni-app': {
        onHide: fn => { window.hidePage = fn }, onShow: fn => { window.showPage = fn },
      },
      // Keep account presence out of this offline test. The feed owns its hide/show handlers.
      '@/app-shell/presence/use-presence-video-keepalive': { usePresenceVideoKeepAlive() {} },
    }
    window.plus = { os: { name: platform } }
    window.uni = {}
    for (const [name, js] of Object.entries(modules)) {
      const exports = {}
      new Function('exports', 'require', js)(exports, id => deps[id] ?? {})
      deps[name] = exports
    }
    const items = clips.map((playUrl, i) => ({
      videoId: String(i), orientation: i === 0 ? 'LANDSCAPE' : 'PORTRAIT', playUrl,
      title: '测试画面', author: { kind: 'PLATFORM', name: '测试作者' }, tags: [], refs: [],
      likeCount: 0, commentCount: 0, durationSeconds: 8,
    }))
    const props = {
      cityCode: '370500', feed: 'RECOMMEND', startVideoId: String(start), getAccessToken: () => null,
      api: { loadStream: async () => ({ items: items.slice(start) }), loadVideo: async id => items[+id] },
    }
    const feedVideo = deps.renderer.default?.methods
    const app = Vue.createApp({
      setup: () => ({ ...props, ...deps.page.default.setup(props, { expose() {}, emit() {} }), feedVideo }),
      template,
    })
    window.syncCalls = 0
    // Model uni's change:prop callback: only fires when the bound prop value actually changes.
    function change(el, binding, vnode, old) {
      const name = binding.arg
      if (old && vnode.props[name] === old.props[name]) return
      window.syncCalls += 1
      binding.value.call(feedVideo, vnode.props[name], (old ?? vnode).props[name], null, { $el: el })
    }
    app.directive('bridge', { mounted: change, updated: change })
    app.component('LineIcon', deps.LineIcon.default)
    app.mount('#app')
  }, {
    platform, start, clips: [clip('robot-coding'), clip('dog-patrol'), clip('dog-patrol')],
    modules: {
      '../../../shared/time/beijing-time': compile(read('shared/time/beijing-time.ts')),
      '../../domain/content': compile(content('domain/content.ts')),
      '../../application/video-view': compile(content('application/video-view.ts')),
      '../../application/video-feed-session': compile(content('application/video-feed-session.ts')),
      '../../application/discover-video-entry': compile(content('application/discover-video-entry.ts')),
      './line-icons': compile(read('shared/ui/line-icons.ts')),
      LineIcon: compile(iconScript.content),
      renderer: source.includes('lang="renderjs"') ? compile(content('presentation/video/android-feed-video.ts')) : '',
      page: compile(script.content),
    },
    template: descriptor.template.content.replaceAll(':change:', 'v-bridge:').replace(/<video\b/g, '<uni-video'),
  })
}

async function swipe(page, from, to) {
  const cdp = await page.context().newCDPSession(page)
  for (const [type, y] of [['touchStart', from], ['touchMove', to], ['touchEnd', 0]]) {
    await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: y ? [{ x: 130, y }] : [] })
  }
  await cdp.detach()
}

test('Android feed uses inline frames, with tappable controls and vertical swipes', async t => {
  const browser = await launchBrowser()
  t.after(() => browser.close())
  for (const [width, height, start] of [[375, 812, 0], [320, 640, 1]]) {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: true, offline: true })
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text().slice(0, 100)) })
    page.setDefaultTimeout(5000)
    await mount(page, 'Android', start)
    assert.deepEqual(errors, [])
    const player = page.getByTestId('video-feed-player')
    assert.equal(await player.evaluate(el => el.tagName === 'UNI-VIDEO'), false, 'native player sits above WebView controls')
    const video = page.locator('video')
    await page.waitForFunction(() => document.querySelector('video')?.currentTime > 0)
    assert.ok((await video.boundingBox()).height >= width * 0.55, 'frame height without CSS aspect-ratio')
    assert.equal(await video.evaluate(el => el.muted), false)
    await page.touchscreen.tap(width / 2, height * 0.41)
    const icon = page.getByTestId('video-feed-paused').locator('.line-icon')
    await icon.waitFor({ state: 'visible' })
    await icon.evaluate(img => img.decode())
    assert.ok(await icon.evaluate(img => img.naturalWidth > 0), 'paused play icon must decode')
    assert.equal(await video.evaluate(el => el.paused), true)
    await page.getByTestId('video-feed-progress').press('ArrowRight')
    await page.waitForFunction(() => document.querySelector('video').currentTime >= 5)
    await page.evaluate(async () => { window.hidePage(); await Vue.nextTick(); window.showPage() })
    assert.equal(await video.evaluate(el => el.paused), true)
    await page.getByTestId('video-feed-mute').tap()
    assert.equal(await video.evaluate(el => el.muted), true)
    await page.touchscreen.tap(width / 2, height * 0.41)
    await page.waitForFunction(() => !document.querySelector('video').paused)
    await icon.waitFor({ state: 'detached' })
    const syncBeforePlaybackTick = await page.evaluate(() => window.syncCalls)
    await page.waitForFunction(() => document.querySelector('video')?.currentTime > 0.3)
    assert.equal(await page.evaluate(() => window.syncCalls), syncBeforePlaybackTick, 'timeupdate must not re-trigger renderjs sync')
    const reused = await video.elementHandle()
    const dragSession = await page.context().newCDPSession(page)
    await dragSession.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 130, y: 350 }] })
    await dragSession.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 130, y: 270 }] })
    const midDragTransform = await page.locator('.feed__track').evaluate(el => el.style.transform)
    // Chrome versions serialize a zero translation as either 0 or 0px.
    assert.match(midDragTransform, /^translate3d\(0(?:px)?,\s*-80px,\s*0(?:px)?\)$/, 'track must follow finger during touchmove')
    await dragSession.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 130, y: 230 }] })
    await dragSession.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await dragSession.detach()
    await page.locator('[data-video="' + (start + 1) + '"]').waitFor()
    await page.waitForFunction(() => document.querySelector('video')?.currentTime > 0)
    assert.equal(await reused.evaluate(el => el === document.querySelector('video') && el.isConnected), true, 'single video decoder instance is reused')
    assert.equal(await video.count(), 1)
    await swipe(page, 230, 350)
    await page.locator('[data-video="' + start + '"]').waitFor()
    await page.waitForFunction(() => document.querySelector('video')?.currentTime > 0)
    assert.equal(await video.evaluate(el => el.muted), true)
    await page.evaluate(() => window.hidePage())
    await page.waitForFunction(() => document.querySelector('video').paused)
    await page.evaluate(() => window.showPage())
    await page.waitForFunction(() => !document.querySelector('video').paused)
    assert.deepEqual(errors, [])
    await page.close()
  }
})

test('blocked autoplay keeps the play button and a refused tap gives a visible retry', async t => {
  const browser = await launchBrowser()
  t.after(() => browser.close())
  const page = await browser.newPage({ offline: true, hasTouch: true })
  page.setDefaultTimeout(5000)
  await page.evaluate(() => {
    window.allowPlayback = HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = () => Promise.reject(new DOMException('blocked', 'NotAllowedError'))
  })
  await mount(page, 'Android', 0)
  await page.getByTestId('video-feed-paused').waitFor()
  await page.getByTestId('video-feed-toggle').tap()
  await page.evaluate(() => { HTMLMediaElement.prototype.play = window.allowPlayback })
  await page.getByText('视频播放失败，重试播放').tap()
  await page.waitForFunction(() => document.querySelector('video')?.currentTime > 0)
})

test('the iOS branch still selects the uni-app video component', async t => {
  const browser = await launchBrowser()
  t.after(() => browser.close())
  const page = await browser.newPage({ offline: true })
  await mount(page, 'iOS', 0)
  assert.equal(await page.locator('uni-video').count(), 1)
  assert.equal(await page.locator('video').count(), 0)
})
