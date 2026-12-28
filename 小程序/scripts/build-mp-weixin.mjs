import { spawnSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { verifyMpWeixinBundle } from './optimize-mp-weixin-bundle.mjs'

const scriptDir = dirname(fileURLToPath(import.meta.url))
const projectRoot = resolve(scriptDir, '..')
// Concurrent builds must not prune or relocate another compiler's staging files.
const stageDir = join(projectRoot, 'dist', 'build', '.mp-weixin-stage-' + process.pid)
const targetDir = join(projectRoot, 'dist', 'build', 'mp-weixin')

const PRESERVED_TARGET_FILES = new Set(['project.private.config.json'])

function toPosix(p) {
  return p.replace(/\\/g, '/')
}

function walkFiles(dir, baseDir = dir, out = []) {
  if (!existsSync(dir)) return out
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      walkFiles(full, baseDir, out)
    } else if (entry.isFile()) {
      out.push(toPosix(relative(baseDir, full)))
    }
  }
  return out
}

function removeEmptyDirs(dir, keepRoot = true) {
  if (!existsSync(dir)) return
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      removeEmptyDirs(join(dir, entry.name), false)
    }
  }
  if (!keepRoot && readdirSync(dir).length === 0) {
    rmSync(dir, { recursive: true, force: true })
  }
}

function filesIdentical(src, dst) {
  const sStat = statSync(src)
  const dStat = statSync(dst)
  if (sStat.size !== dStat.size) return false
  return readFileSync(src).equals(readFileSync(dst))
}

function runUniBuildToStage(extraArgs) {
  const uniJs = join(projectRoot, 'node_modules', '@dcloudio', 'vite-plugin-uni', 'bin', 'uni.js')
  const args = ['build', '-p', 'mp-weixin', '--outDir', stageDir, ...extraArgs]
  const env = { ...process.env, UNI_PLATFORM: 'mp-weixin' }

  if (existsSync(uniJs)) {
    const res = spawnSync(process.execPath, [uniJs, ...args], {
      cwd: projectRoot,
      env,
      stdio: 'inherit',
    })
    if (res.error) throw res.error
    if (res.status !== 0) process.exit(res.status ?? 1)
    return
  }

  const uniCmd = join(projectRoot, 'node_modules', '.bin', process.platform === 'win32' ? 'uni.cmd' : 'uni')
  const res = spawnSync(uniCmd, args, {
    cwd: projectRoot,
    env,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  })
  if (res.error) throw res.error
  if (res.status !== 0) process.exit(res.status ?? 1)
}

function syncStageToTarget() {
  mkdirSync(targetDir, { recursive: true })
  const stageFiles = walkFiles(stageDir)
  const stageSet = new Set(stageFiles)
  const targetFiles = walkFiles(targetDir)

  let removedCount = 0
  for (const rel of targetFiles) {
    if (PRESERVED_TARGET_FILES.has(rel)) continue
    if (!stageSet.has(rel)) {
      rmSync(join(targetDir, rel), { force: true })
      removedCount++
    }
  }

  let copiedCount = 0
  let skippedCount = 0
  for (const rel of stageFiles) {
    const src = join(stageDir, rel)
    const dst = join(targetDir, rel)
    if (existsSync(dst) && filesIdentical(src, dst)) {
      skippedCount++
      continue
    }
    mkdirSync(dirname(dst), { recursive: true })
    copyFileSync(src, dst)
    copiedCount++
  }

  removeEmptyDirs(targetDir, true)
  return { copiedCount, skippedCount, removedCount }
}

function main() {
  const extraArgs = process.argv.slice(2)
  rmSync(stageDir, { recursive: true, force: true })
  console.log(`[build:mp-weixin] Building into staging dir: ${stageDir}`)

  runUniBuildToStage(extraArgs)

  if (!existsSync(join(stageDir, 'app.json'))) {
    throw new Error(`Staging build did not produce app.json in ${stageDir}`)
  }

  const stats = syncStageToTarget()
  rmSync(stageDir, { recursive: true, force: true })
  console.log(
    `[build:mp-weixin] Synced staging -> dist/build/mp-weixin (copied ${stats.copiedCount}, unchanged ${stats.skippedCount}, removed ${stats.removedCount}).`,
  )

  verifyMpWeixinBundle(targetDir, { checkBudgets: true })
}

main()
