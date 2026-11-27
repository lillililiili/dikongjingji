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
    env: { VITE_INSPECTION_API_BASE_URL: testApi },
    url: baseURL,
    reuseExistingServer: true,
    timeout: 60_000,
  },
})
