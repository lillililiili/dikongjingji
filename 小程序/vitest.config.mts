import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

import { releaseDefines } from './src/app-shell/release/feature-flags'

declare const process: { env: Record<string, string | undefined> }
process.env.TZ = 'America/New_York'

export default defineConfig({
  resolve: {
    alias: {
      '@': resolve('src'),
      '@packages': resolve('packages'),
    },
  },
  define: releaseDefines({}),
  test: {
    environment: 'node',
    globals: true,
    include: ['src/**/*.test.ts'],
  },
})
