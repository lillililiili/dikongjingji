import {
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { basename, extname, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'

import { expect, test, type APIRequestContext, type Page } from '@playwright/test'

interface TimedSample {
  durationMs: number
  ok: boolean
}

function percentile(values: readonly number[], ratio: number): number {
  const sorted = [...values].sort((left, right) => left - right)
  const index = Math.min(
    sorted.length - 1,
    Math.ceil(sorted.length * ratio) - 1,
  )
  return Number(sorted[index].toFixed(2))
}

async function sampleApi(
  request: APIRequestContext,
  path: string,
  count: number,
): Promise<TimedSample[]> {
  const samples: TimedSample[] = []

  for (let index = 0; index < count; index += 1) {
    const startedAt = performance.now()
    const response = await request.get(path)
    samples.push({
      durationMs: performance.now() - startedAt,
      ok: response.ok(),
    })
  }

  return samples
}

function summarize(samples: readonly TimedSample[]) {
  const durations = samples.map((sample) => sample.durationMs)
  const failures = samples.filter((sample) => !sample.ok).length

  return {
    samples: samples.length,
    p50Ms: percentile(durations, 0.5),
    p95Ms: percentile(durations, 0.95),
    maxMs: Number(Math.max(...durations).toFixed(2)),
    errorRate: failures / samples.length,
  }
}

function listFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const path = resolve(directory, entry)
    return statSync(path).isDirectory() ? listFiles(path) : [path]
  })
}

function bundleMetrics(buildDirectory: string) {
  const files = listFiles(buildDirectory).map((path) => {
    const bytes = readFileSync(path)
    return {
      file: basename(path),
      extension: extname(path),
      rawBytes: bytes.byteLength,
      gzipBytes: gzipSync(bytes).byteLength,
    }
  })
  const indexPath = resolve(buildDirectory, 'index.html')
  const indexHtml = readFileSync(indexPath, 'utf8')
  const initialFileNames = new Set([
    'index.html',
    ...Array.from(
      indexHtml.matchAll(/(?:src|href)="\/([^"]+)"/g),
      (match) => basename(match[1]),
    ),
  ])
  const initialFiles = files.filter((item) =>
    initialFileNames.has(item.file),
  )
  const inspectionChunks = files.filter((item) =>
    item.file.toLowerCase().includes('inspection'),
  )

  return {
    fileCount: files.length,
    rawBytes: files.reduce((sum, item) => sum + item.rawBytes, 0),
    gzipBytes: files.reduce((sum, item) => sum + item.gzipBytes, 0),
    initialRawBytes: initialFiles.reduce(
      (sum, item) => sum + item.rawBytes,
      0,
    ),
    initialGzipBytes: initialFiles.reduce(
      (sum, item) => sum + item.gzipBytes,
      0,
    ),
    initialFiles,
    inspectionChunks,
  }
}

async function enterPortal(page: Page): Promise<number> {
  await page.goto('/#/pages/home/index')
  await page.locator('uni-tabbar .uni-tabbar__item').nth(1).click()
  const startedAt = performance.now()
  await page.getByTestId('inspection-entry').click()
  await expect(page.getByTestId('inspection-portal')).toBeVisible()
  await expect(page.getByTestId('portal-category-power')).toBeVisible()
  return performance.now() - startedAt
}

test('记录真实 API、交互、滚动、图片和包体指标', async ({
  page,
  request,
}) => {
  const endpointPaths = {
    portal: '/api/v1/inspection/portal?cityCode=370500',
    filters: '/api/v1/inspection/filters?cityCode=370500',
    services:
      '/api/v1/inspection/services?cityCode=370500&sort=COMPREHENSIVE&page=1&size=5',
  }
  const apiSamples = Object.fromEntries(
    await Promise.all(
      Object.entries(endpointPaths).map(async ([name, path]) => [
        name,
        summarize(await sampleApi(request, path, 30)),
      ]),
    ),
  )

  await page.addInitScript(() => {
    const longTasks: number[] = []
    ;(window as typeof window & { __inspectionLongTasks: number[] })
      .__inspectionLongTasks = longTasks

    if ('PerformanceObserver' in window) {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          longTasks.push(entry.duration)
        }
      }).observe({ entryTypes: ['longtask'] })
    }
  })

  const interactiveMs = await enterPortal(page)
  await page.getByTestId('portal-view-all').click()
  await expect(page.getByTestId('inspection-catalog')).toBeVisible()

  const frameDeltas = await page.evaluate(
    () =>
      new Promise<number[]>((resolveFrameDeltas) => {
        const values: number[] = []
        let previous = performance.now()
        let frame = 0
        const scrollElement = document.querySelector(
          '[data-testid="catalog-scroll"] .uni-scroll-view',
        )

        function step(timestamp: number): void {
          values.push(timestamp - previous)
          previous = timestamp
          if (scrollElement instanceof HTMLElement) {
            scrollElement.scrollTop += 8
          } else {
            window.scrollBy(0, 8)
          }
          frame += 1
          if (frame < 120) {
            requestAnimationFrame(step)
          } else {
            resolveFrameDeltas(values)
          }
        }

        requestAnimationFrame(step)
      }),
  )
  const longTasks = await page.evaluate(
    () =>
      (
        window as typeof window & {
          __inspectionLongTasks?: number[]
        }
      ).__inspectionLongTasks ?? [],
  )
  const imageState = await page.locator('img').evaluateAll((images) => ({
    requested: images.length,
    failed: images.filter(
      (image) =>
        image instanceof HTMLImageElement &&
        image.complete &&
        image.naturalWidth === 0,
    ).length,
  }))
  const outputDirectory = resolve(
    __dirname,
    '../../../.planning/i1-full-run/t12-performance',
  )
  mkdirSync(outputDirectory, { recursive: true })

  const report = {
    measuredAt: new Date().toISOString(),
    browser: 'Microsoft Edge via Playwright',
    viewport: { width: 390, height: 844 },
    cache: 'browser default; API samples use isolated request context',
    api: apiSamples,
    interactive: {
      serviceEntryToStablePortalMs: Number(interactiveMs.toFixed(2)),
    },
    scroll: {
      frames: frameDeltas.length,
      maxFrameDeltaMs: Number(Math.max(...frameDeltas).toFixed(2)),
      jankFramesOver50Ms: frameDeltas.filter((value) => value > 50)
        .length,
      longTasksOver50Ms: longTasks.filter((value) => value > 50).length,
      totalBlockingMs: Number(
        longTasks
          .reduce((sum, value) => sum + Math.max(0, value - 50), 0)
          .toFixed(2),
      ),
    },
    images: {
      ...imageState,
      failureRate:
        imageState.requested === 0
          ? 0
          : imageState.failed / imageState.requested,
    },
    bundles: bundleMetrics(
      resolve(__dirname, '../dist/build/h5'),
    ),
    notes: [
      'API P50/P95 is a local development-environment sample of 30 requests per endpoint.',
      '20/50/200 item synthetic rendering and rapid-category concurrency are recorded by the companion performance test.',
    ],
  }

  writeFileSync(
    resolve(outputDirectory, 'runtime-metrics.json'),
    `${JSON.stringify(report, null, 2)}\n`,
    'utf8',
  )

  expect(Object.values(apiSamples).every((item) => item.errorRate === 0))
    .toBe(true)
  expect(
    Object.values(apiSamples).every((item) => item.p95Ms <= 1_500),
  ).toBe(true)
})

test('记录 20/50/200 条测试数据渲染与快速分类并发', async ({
  browser,
  request,
}) => {
  const baseResponse = await request.get(
    '/api/v1/inspection/services?cityCode=370500&page=1&size=5',
  )
  const basePayload = await baseResponse.json()
  const renderResults: Array<{
    items: number
    renderMs: number
    renderedCards: number
  }> = []

  for (const itemCount of [20, 50, 200]) {
    const context = await browser.newContext({
      baseURL: 'http://127.0.0.1:5182',
      viewport: { width: 390, height: 844 },
    })
    const page = await context.newPage()
    await page.route('**/api/v1/inspection/services?**', async (route) => {
      const items = Array.from({ length: itemCount }, (_, index) => {
        const template =
          basePayload.items[index % basePayload.items.length]
        return {
          ...template,
          serviceId: `${template.serviceId}-${itemCount}-${index}`,
          serviceNo: `${template.serviceNo}-${itemCount}-${index}`,
        }
      })
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          page: 1,
          size: itemCount,
          total: itemCount,
          hasMore: false,
          items,
        }),
      })
    })

    await page.goto('/#/pages/home/index')
    await page.locator('uni-tabbar .uni-tabbar__item').nth(1).click()
    await page.getByTestId('inspection-entry').click()
    await expect(page.getByTestId('inspection-portal')).toBeVisible()
    const startedAt = performance.now()
    await page.getByTestId('portal-view-all').click()
    await expect(
      page.locator('[data-testid^="catalog-service-"]'),
    ).toHaveCount(itemCount)
    renderResults.push({
      items: itemCount,
      renderMs: Number((performance.now() - startedAt).toFixed(2)),
      renderedCards: await page
        .locator('[data-testid^="catalog-service-"]')
        .count(),
    })
    await context.close()
  }

  const context = await browser.newContext({
    baseURL: 'http://127.0.0.1:5182',
    viewport: { width: 390, height: 844 },
  })
  const page = await context.newPage()
  let inFlight = 0
  let maxConcurrent = 0
  const completedCategories: string[] = []

  page.on('request', (requestEvent) => {
    if (requestEvent.url().includes('/api/v1/inspection/services?')) {
      inFlight += 1
      maxConcurrent = Math.max(maxConcurrent, inFlight)
    }
  })
  const finishRequest = (url: string): void => {
    if (url.includes('/api/v1/inspection/services?')) {
      inFlight = Math.max(0, inFlight - 1)
      const category = new URL(url).searchParams.get('categoryCode')
      if (category) {
        completedCategories.push(category)
      }
    }
  }
  page.on('requestfinished', (requestEvent) =>
    finishRequest(requestEvent.url()),
  )
  page.on('requestfailed', (requestEvent) =>
    finishRequest(requestEvent.url()),
  )

  await page.goto('/#/pages/home/index')
  await page.locator('uni-tabbar .uni-tabbar__item').nth(1).click()
  await page.getByTestId('inspection-entry').click()
  await expect(page.getByTestId('inspection-portal')).toBeVisible()
  await page.getByTestId('portal-view-all').click()
  await expect(page.getByTestId('inspection-catalog')).toBeVisible()
  await Promise.all([
    page.getByTestId('catalog-category-power').click(),
    page.getByTestId('catalog-category-photovoltaic').click(),
    page.getByTestId('catalog-category-oil_gas').click(),
  ])
  await expect(page.getByTestId('catalog-category-oil_gas')).toHaveClass(
    /catalog-categories__chip--active/,
  )
  await page.waitForTimeout(300)
  await context.close()

  const outputDirectory = resolve(
    __dirname,
    '../../../.planning/i1-full-run/t12-performance',
  )
  mkdirSync(outputDirectory, { recursive: true })
  writeFileSync(
    resolve(outputDirectory, 'scale-and-concurrency.json'),
    `${JSON.stringify(
      {
        measuredAt: new Date().toISOString(),
        dataSource:
          'Playwright-only synthetic services response; production code and build are unchanged.',
        renderResults,
        rapidCategory: {
          maxConcurrent,
          completedCategories,
          finalCategory: 'OIL_GAS',
        },
      },
      null,
      2,
    )}\n`,
    'utf8',
  )

  expect(renderResults.every((item) => item.renderedCards === item.items))
    .toBe(true)
})
