import { defineConfig, devices } from '@playwright/test'

const baseURL =
  process.env.PLAYWRIGHT_BASE_URL ?? 'http://127.0.0.1:5182'

export default defineConfig({
  testDir: './e2e',
  outputDir: '../../.planning/i1-full-run/playwright-output',
  fullyParallel: false,
  workers: 1,
  timeout: 30_000,
  expect: {
    timeout: 10_000,
  },
  reporter: [['line']],
  use: {
    ...devices['Desktop Edge'],
    baseURL,
    channel: 'msedge',
    viewport: { width: 390, height: 844 },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  webServer: {
    command:
      'npm.cmd run dev:h5 -- --host 0.0.0.0 --port 5182 --strictPort',
    url: baseURL,
    reuseExistingServer: true,
    timeout: 60_000,
  },
})
