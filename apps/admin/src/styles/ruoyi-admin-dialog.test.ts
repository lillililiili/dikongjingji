import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

describe('后台全局弹窗内部滚动样式约束', () => {
  const css = readFileSync(resolve(__dirname, './ruoyi-admin.css'), 'utf8')

  it('限制非全屏 el-dialog 最大视口高度并禁止遮罩层出现外层双滚动条', () => {
    expect(css).toMatch(/\.el-overlay-dialog\s*\{[^}]*display:\s*flex;[^}]*overflow:\s*hidden\s*!important;/s)
    expect(css).toMatch(/\.el-dialog\s*\{[^}]*display:\s*flex;[^}]*flex-direction:\s*column;/s)
    expect(css).toMatch(/\.el-dialog:not\(\.is-fullscreen\)\s*\{[^}]*max-height:\s*calc\(100vh\s*-\s*48px\);/s)
  })

  it('固定弹窗头部与底部操作栏，仅让 el-dialog__body 内部纵向滚动', () => {
    expect(css).toMatch(/\.el-dialog__header\s*\{[^}]*flex-shrink:\s*0;/s)
    expect(css).toMatch(/\.el-dialog__footer\s*\{[^}]*flex-shrink:\s*0;/s)
    expect(css).toMatch(/\.el-dialog__body\s*\{[^}]*flex:\s*1\s+1\s+auto;[^}]*min-height:\s*0;[^}]*overflow-y:\s*auto;/s)
  })
})
