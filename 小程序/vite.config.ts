import { spawnSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { resolve, sep } from 'node:path'

import { defineConfig, loadEnv, type Plugin } from 'vite'
import uni from '@dcloudio/vite-plugin-uni'
import { autoImagePlugin } from './scripts/auto-image'

import customerManifest from './src/manifest.json'
import { releaseDefines } from './src/app-shell/release/feature-flags'
import publicAssetExclusions from './scripts/public-asset-exclusions.json'

declare const process: { env: Record<string, string | undefined>; execPath: string }

const h5Title = customerManifest.h5.title

// Turns the release configuration (src/app-shell/release/release-features.json and the
// VITE_FEATURE_* / VITE_PLATFORM_PREVIEW_ENABLED variables) into compile-time constants.
function releaseFlags(): Plugin {
  return {
    name: 'low-altitude:release-flags',
    config(config, { mode }) {
      const envDir = config.envDir ?? config.root ?? '.'
      return { define: releaseDefines(loadEnv(mode, envDir, 'VITE_')) }
    },
  }
}

// uni copies the whole static tree; remove listed paths on non-preview builds.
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

// Prune unused/oversized static assets, apply compressed MP overrides, split non-tab page directories
// into subPackages in app.json, and relocate subpackage-exclusive compiled modules into <root>/_sub/.
function optimizeMpWeixin(): Plugin {
  let rootDir = ''
  let outDir = ''
  return {
    name: 'low-altitude:optimize-mp-weixin',
    apply: 'build',
    configResolved(config) {
      rootDir = config.root
      outDir = resolve(config.root, config.build.outDir)
    },
    closeBundle: {
      order: 'post',
      sequential: true,
      handler() {
        if (process.env.UNI_PLATFORM !== 'mp-weixin') return
        const scriptPath = resolve(rootDir, 'scripts', 'optimize-mp-weixin-bundle.mjs')
        const result = spawnSync(process.execPath, [scriptPath, outDir], { stdio: 'inherit' })
        if (result.error) throw result.error
        if (result.status !== 0) {
          throw new Error(`mp-weixin bundle optimization failed with exit code ${result.status}`)
        }
      },
    },
  }
}

export default defineConfig({
  define: { __PILOT_CLIENT__: false },
  build: {
    target: 'es2015',
  },
  resolve: {
    alias: {
      '@': resolve('src'),
      '@packages': resolve('packages'),
    },
  },
  plugins: [
    ...(process.env.UNI_PLATFORM === 'mp-weixin' ? [autoImagePlugin()] : []),
    uni(),
    releaseFlags(),
    stripPreviewAssets(),
    optimizeMpWeixin(),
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
