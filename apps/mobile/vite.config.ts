import { rmSync } from 'node:fs'
import { resolve, sep } from 'node:path'

import { defineConfig, loadEnv, type Plugin } from 'vite'
import uni from '@dcloudio/vite-plugin-uni'

import customerManifest from './src/manifest.json'
import pilotManifest from './pilot/manifest.json'
import { releaseDefines } from './src/app-shell/release/feature-flags'
import publicAssetExclusions from './scripts/public-asset-exclusions.json'

declare const process: { env: Record<string, string | undefined> }
const pilot = process.env.PILOT_CLIENT === 'true'
const h5Title = (pilot ? pilotManifest : customerManifest).h5.title

// Turns the release configuration (src/app-shell/release/release-features.json and the
// VITE_FEATURE_* / VITE_PLATFORM_PREVIEW_ENABLED variables) into compile-time constants
// (docs/ops/发布开关.md). It reads the env the way vite does, from the env directory uni settled on.
function releaseFlags(): Plugin {
  return {
    name: 'low-altitude:release-flags',
    config(config, { mode }) {
      const envDir = config.envDir ?? config.root ?? '.'
      return { define: releaseDefines(loadEnv(mode, envDir, 'VITE_')) }
    },
  }
}

// uni copies the whole static tree, including prototype artwork and retired illustrations.
// Keep the source assets for previews and remove the listed paths from public H5 and App builds.
function stripPreviewAssets(): Plugin {
  let publicBuild = false
  let outDir = ''
  return {
    name: 'low-altitude:strip-preview-assets',
    apply: 'build',
    configResolved(config) {
      publicBuild = loadEnv(config.mode, config.envDir, 'VITE_').VITE_PLATFORM_PREVIEW_ENABLED !== 'true'
      outDir = resolve(config.root, config.build.outDir)
    },
    closeBundle: {
      order: 'post',
      sequential: true,
      handler() {
        if (!publicBuild) return
        const staticRoot = resolve(outDir, 'static') + sep
        for (const asset of publicAssetExclusions) {
          const target = resolve(outDir, asset)
          if (!target.startsWith(staticRoot)) throw new Error(`Invalid public asset exclusion: ${asset}`)
          rmSync(target, { recursive: true, force: true })
        }
      },
    },
  }
}

export default defineConfig({
  define: { __PILOT_CLIENT__: pilot },
  ...(pilot ? { cacheDir: 'node_modules/.vite-pilot' } : {}),
  plugins: [
    uni(), releaseFlags(), stripPreviewAssets(),
    ...(pilot ? [{
      name: 'pilot:h5-entry',
      transformIndexHtml: {
        order: 'pre' as const,
        handler: (html: string) => html
          .replace('/src/main.ts', '/pilot/main.ts')
          .replace('/static/app-icons/baigongzhihui-72.png', '/static/pilot-72.png')
          .replace('/static/app-icons/baigongzhihui-180.png', '/static/pilot-192.png'),
      },
    }] : []),
    // uni caches the manifest at startup. Use the current title after a Vite config reload.
    {
      name: 'h5:manifest-title',
      apply: 'serve',
      transformIndexHtml: {
        order: 'post',
        handler: (html) => html.replace(/<title>.*?<\/title>/, '<title>' + h5Title + '</title>'),
      },
    },
  ],
})
