import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { productionBuildEnv, requireBuildApiAddress } from './release-flags.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(import.meta.url)
const [command, platform, ...args] = process.argv.slice(2)
const build = command === 'build'
if (!['dev', 'build'].includes(command) || !['h5', 'app'].includes(platform))
  throw new Error('请选择 dev/build 和 h5/app')
if (build) requireBuildApiAddress(productionBuildEnv(), true)
const uniCli = resolve(dirname(require.resolve('@dcloudio/vite-plugin-uni/package.json')), 'bin/uni.js')
const result = spawnSync(
  process.execPath,
  [uniCli, ...(build ? ['build'] : []), '-p', platform, ...args],
  {
    cwd: root,
    stdio: 'inherit',
    env: {
      ...process.env,
      UNI_INPUT_DIR: resolve(root, 'pilot'),
      UNI_OUTPUT_DIR: process.env.UNI_OUTPUT_DIR || resolve(root, 'dist/pilot', build ? 'build' : 'dev', platform),
      PILOT_CLIENT: 'true',
      ...(!build && !process.env.VITE_INSPECTION_API_BASE_URL
        ? { VITE_INSPECTION_API_BASE_URL: 'http://127.0.0.1:18545' }
        : {}),
    },
  },
)
if (result.error) throw result.error
process.exitCode = result.status ?? 1
