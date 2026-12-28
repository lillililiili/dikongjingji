import { compileScript, parse } from '@vue/compiler-sfc'
import { describe, expect, it } from 'vitest'
import { withAutomaticImages } from '../../../scripts/auto-image'

const file = 'FuturePage.vue'
function transform(template: string) {
  const source = '<script setup lang="ts">const url = "photo"; const fail = () => {}</script>\n'
    + '<template>' + template + '</template>'
  const result = withAutomaticImages(source, file)
  const { descriptor, errors } = parse(result, { filename: file })
  expect(errors).toEqual([])
  compileScript(descriptor, { id: 'test', inlineTemplate: true })
  return result
}

describe('default mini-program image policy', () => {
  it('optimizes new page images and preserves the original source outside the rendered tag', () => {
    const code = transform('<image :src="url" lazy-load /><button @click="fail(url)">查看原图</button>')
    expect(code).toContain(':src="mpAutoImage(url, 960)" webp @error="mpAutoRetry(url, 960)"')
    expect(code).toContain('@click="fail(url)"')
  })
  it('respects explicit originals, static assets and existing thumbnail sizes', () => {
    const code = transform('<image :src="url" data-original /><image src="/static/a.png" /><image :src="thumbnail(url, 160)" />')
    expect(code).not.toContain('mpAutoImage')
  })
  it('runs the old error handler only if the original also failed', () => {
    const code = transform('<image :src="url" @error="fail" />')
    expect(code).toContain('if (!mpAutoRetry(url, 960)) { fail($event); }')
  })
})
