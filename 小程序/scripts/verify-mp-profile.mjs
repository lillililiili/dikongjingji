import { deepStrictEqual, ok } from 'node:assert'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { PREVIEW_BUILD_ENV, productionBuildEnv, readReleaseFeatures, resolveReleaseFlags } from './release-flags.mjs'

const [, , dir, profile] = process.argv
if (!dir || !['preview', 'public'].includes(profile)) {
  throw new Error('Usage: node scripts/verify-mp-profile.mjs <distDir> preview|public')
}
const read = file => readFileSync(join(dir, file), 'utf8')
const app = JSON.parse(read('app.json'))
const tabs = ['home', 'discover', 'shop', 'cart', 'mine'].map(name => 'pages/' + name + '/index')
deepStrictEqual(app.tabBar.list.map(item => item.pagePath), tabs)
deepStrictEqual(app.tabBar.list.map(item => item.text), ['首页', '发现', '商城', '购物车', '我的'])
for (const tab of tabs) {
  ok(app.pages.includes(tab), 'Missing main page ' + tab)
  ok(read(tab + '.wxml').includes('<root-app-tab-bar'), 'Missing tab bar on ' + tab)
}
ok(app.subPackages.some(pkg => pkg.root === 'pages/message' && pkg.pages.includes('index')), 'Missing message center')
for (const [root, pages] of [
  ['pages/circle', ['post', 'edit', 'profile', 'inbox', 'chat', 'link', 'request', 'work']],
  ['pages/partners', ['index']],
]) {
  const pkg = app.subPackages.find(item => item.root === root)
  for (const page of pages) ok(pkg?.pages.includes(page), 'Missing page ' + root + '/' + page)
}
const circle = read('features/circle/preview.js')
const enabledPreview = /\bexports\.preview\s*=\s*(!0|!1|true|false)\b/.exec(circle)
ok(enabledPreview && ['true', '!0'].includes(enabledPreview[1]) === (profile === 'preview'), 'Circle preview gate mismatch')
if (profile === 'public') {
  ok(!/sample-\d+|data:image\/webp;base64,/.test(circle), 'Circle preview records in public build')
}

// Resolve build-time overrides exactly as in the client. Inspect every relocated copy, too.
const features = readReleaseFeatures()
const env = { ...productionBuildEnv(), [PREVIEW_BUILD_ENV]: String(profile === 'preview') }
const expected = resolveReleaseFlags(env, features).features
const files = readdirSync(dir, { recursive: true }).map(file => file.replaceAll('\\', '/'))
let copies = 0
for (const { key, flag, file } of features) {
  const path = file.replace(/^src\//, '').replace(/\.ts$/, '.js')
  const matches = files.filter(f => f.replace(/^.*\/_sub\//, '') === path)
  ok(matches.length, 'Missing compiled flag module ' + path)
  for (const match of matches) {
    const assignment = new RegExp('\\b' + flag + '\\s*=\\s*(!0|!1|true|false)\\b').exec(read(match))
    ok(assignment, 'Cannot verify ' + flag + ' in ' + match)
    ok(['true', '!0'].includes(assignment[1]) === expected[key], 'Unexpected ' + flag + ' in ' + match)
    copies++
  }
}
const enabled = Object.values(expected).filter(Boolean).length
console.log('[verify:mp-profile] %s: 5 tabs, message center, %d/%d flags enabled, %d copies verified.', profile, enabled, features.length, copies)
