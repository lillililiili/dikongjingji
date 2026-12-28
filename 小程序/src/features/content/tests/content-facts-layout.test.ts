import { parse } from '@vue/compiler-sfc'
import { describe, expect, it } from 'vitest'

import articlePageSource from '../presentation/article/ContentArticlePage.vue?raw'

function cssRuleBody(styleSource: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = new RegExp(`${escaped}\\s*\\{([^}]*)\\}`).exec(styleSource)
  return match?.[1] ?? ''
}

describe('图文详情 FACTS 要点表列宽与换行样式', () => {
  it('keeps 40px minimum for 2-char labels while expanding up to 96px and wrapping longer labels without overlap', () => {
    const { descriptor } = parse(articlePageSource, { filename: 'ContentArticlePage.vue' })
    const style = descriptor.styles.map((block) => block.content).join('\n')

    const facts = cssRuleBody(style, '.article__facts')
    expect(facts).toContain('grid-template-columns: fit-content(96px) minmax(0, 1fr);')
    expect(facts).toContain('align-items: start;')
    expect(facts).not.toContain('grid-template-columns: 40px')

    const key = cssRuleBody(style, '.article__fact-key')
    expect(key).toContain('min-width: 40px;')
    expect(key).toContain('overflow-wrap: anywhere;')
    expect(key).not.toContain('white-space: nowrap')

    const value = cssRuleBody(style, '.article__fact-value')
    expect(value).toContain('min-width: 0;')
    expect(value).toContain('overflow-wrap: anywhere;')
  })
})
