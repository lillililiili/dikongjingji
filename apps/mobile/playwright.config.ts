import { defineConfig, devices } from '@playwright/test'

import { testApi, testMobile as baseURL } from './e2e/support/test-stack'

const publicBuild = process.env.E2E_PUBLIC_BUILD === '1'
if (publicBuild && !process.env.PLAYWRIGHT_BASE_URL) {
  throw new Error('公开包测试需要通过 PLAYWRIGHT_BASE_URL 指定已提供静态构建的地址')
}
const localHttps = ['localhost', '127.0.0.1', '[::1]'].includes(new URL(baseURL).hostname)

export default defineConfig({
  testDir: './e2e',
  outputDir: '../../.planning/nav-plan-c/playwright-output',
  fullyParallel: false,
  workers: 1,
  timeout: 30_000,
  expect: {
    timeout: 10_000,
  },
  reporter: [['line']],
  use: {
    ...devices['Desktop Chrome'],
    baseURL,
    channel: process.env.PLAYWRIGHT_CHANNEL ?? 'chrome',
    viewport: { width: 390, height: 844 },
    screenshot: 'only-on-failure',
    trace: publicBuild ? 'off' : 'retain-on-failure',
    ignoreHTTPSErrors: publicBuild && localHttps,
  },
  webServer: publicBuild ? undefined : {
    command: 'npm run dev:h5 -- --host 127.0.0.1 --port ' + (new URL(baseURL).port || '80') + ' --strictPort',
    // 默认城市和 .env.example 一致：用例直接用链接打开的页面（发布需求、搜索、发现、收藏等）在还没有
    // 页面选过城市时靠它取城市；不带的话这些页面没有城市。
    env: {
      VITE_INSPECTION_API_BASE_URL: testApi,
      VITE_INSPECTION_DEFAULT_CITY_CODE: '370500',
      VITE_INSPECTION_DEFAULT_CITY_NAME: '东营市',
    },
    url: baseURL,
    reuseExistingServer: true,
    timeout: 60_000,
  },
})
