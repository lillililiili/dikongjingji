import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

import { expect, test, type Page } from '@playwright/test'

// S3-1 运营端 / S4-4 补字段（契约 openapi-content.yaml 1.3.0）：图文的正文配图块。
// 真实后端和开发种子（R__dev_content.sql：机器狗夜巡案例“怎么巡”后面的配图）。
// 开发种子记录了受控媒体路径。390 宽截图放在 .planning/style-compare/content，
// 和画板 ContentArticle 并排对照由 content.spec.ts 的 CNT-201 生成。
const CITY = '370500'
const CASE_DOG = 'f3000000-0000-4000-8000-000000000001'
const compareOutput = resolve(__dirname, '../../../.planning/style-compare/content')

async function assertNoHorizontalOverflow(page: Page): Promise<void> {
  const dimensions = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }))
  expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.clientWidth + 1)
}

test.describe('发现内容：正文配图', () => {
  test('CNT-301 案例详情：“怎么巡”步骤后面有配图和图注', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(`/?n=${Date.now()}#/pages/content/article?articleId=${CASE_DOG}&cityCode=${CITY}`)
    const detail = page.getByTestId('content-article')
    await expect(detail).toHaveAttribute('data-state', 'ready')

    const figure = page.getByTestId('content-article-figure')
    await expect(figure).toHaveCount(1)
    await expect(page.getByTestId('content-article-figure-caption'))
      .toHaveText('围墙外侧由无人机补充巡查，机器狗负责地面路线')
    // 正文使用开发库中的实际媒体。
    await expect(figure.locator('img')).toHaveAttribute('src', /content-patrol-drone\.jpg$/)
    // 原来这里的提示块换成了配图：同一句话只出现在图注里。
    await expect(detail.locator('.article__tip', { hasText: '围墙外侧由无人机补充巡查' })).toHaveCount(0)

    // 配图在“白天踏勘，定路线”那组步骤后面、“交付了什么”前面；宽 358（两边各 16）、高 190。
    const steps = await detail.getByText('白天踏勘，定路线').boundingBox()
    const delivered = await detail.getByText('交付了什么').boundingBox()
    const box = await figure.locator('.article__figure-image').boundingBox()
    expect(steps && delivered && box).toBeTruthy()
    expect(box!.y).toBeGreaterThan(steps!.y)
    expect(box!.y + box!.height).toBeLessThan(delivered!.y)
    expect(Math.round(box!.width)).toBe(358)
    expect(Math.round(box!.height)).toBe(190)
    await assertNoHorizontalOverflow(page)

    mkdirSync(compareOutput, { recursive: true })
    await figure.screenshot({ path: resolve(compareOutput, 'ContentArticle-figure-app.png') })
  })
})
