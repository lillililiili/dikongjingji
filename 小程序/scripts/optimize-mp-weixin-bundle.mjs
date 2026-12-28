import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, posix, relative, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

// Use the same native tag list as the installed WeChat compiler.
const requireWeixin = createRequire(import.meta.resolve('@dcloudio/uni-mp-weixin/package.json'))
const { isMiniProgramNativeTag } = requireWeixin('@dcloudio/uni-shared')
const WXML_DIRECTIVES = new Set(['block', 'slot', 'template', 'import', 'include', 'wxs'])

const scriptDir = dirname(fileURLToPath(import.meta.url))
const defaultAllowlistPath = join(scriptDir, 'mp-asset-allowlist.json')
const defaultOverrideDir = join(scriptDir, 'mp-assets-override')

const UNIT_EXTS = ['.js', '.json', '.wxml', '.wxss']
const REQUIRE_RE = /(?<![.\w$])require\((['"])([^'"]+)\1\)/g
const IMPORT_CSS_RE = /@import\s+(['"])([^'"]+)\1/g

const MAX_MAIN_BYTES = 2 * 1024 * 1024
const CODE_QUALITY_MAX_MAIN_BYTES = 1.5 * 1024 * 1024
const MAX_SUB_BYTES = 2 * 1024 * 1024
const MAX_TOTAL_BYTES = 20 * 1024 * 1024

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

function isLocalSpecifier(spec) {
  return spec.startsWith('./') || spec.startsWith('../') || spec.startsWith('/')
}

function resolveBase(fromRel, spec) {
  const fromDir = posix.dirname(fromRel)
  const raw = spec.startsWith('/')
    ? spec.slice(1)
    : posix.normalize(posix.join(fromDir === '.' ? '' : fromDir, spec))
  return raw.replace(/^\.\//, '')
}

function makeRelative(fromRel, toRel) {
  const fromDir = posix.dirname(fromRel)
  let rel = posix.relative(fromDir === '.' ? '' : fromDir, toRel)
  if (!rel.startsWith('./') && !rel.startsWith('../')) {
    rel = `./${rel}`
  }
  return rel
}

function stripUnitExt(relPath) {
  for (const ext of UNIT_EXTS) {
    if (relPath.endsWith(ext)) {
      return relPath.slice(0, -ext.length)
    }
  }
  return relPath
}

function findPackageOf(relPath, subRoots) {
  for (const root of subRoots) {
    if (relPath.startsWith(`${root}/`)) return root
  }
  return 'MAIN'
}

function resolveJsTarget(fileSet, fromRel, spec) {
  const base = resolveBase(fromRel, spec)
  const candidates = [base, `${base}.js`, `${base}/index.js`]
  for (const c of candidates) {
    if (fileSet.has(c)) return c
  }
  return null
}

function resolveComponentBase(fileSet, fromRel, spec) {
  const base = resolveBase(fromRel, spec)
  const candidates = [base, `${base}/index`]
  for (const c of candidates) {
    if (fileSet.has(`${c}.json`) || fileSet.has(`${c}.js`) || fileSet.has(`${c}.wxml`)) {
      return c
    }
  }
  return null
}

function resolveCssTarget(fileSet, fromRel, spec) {
  const base = resolveBase(fromRel, spec)
  const candidates = [base, `${base}.wxss`]
  for (const c of candidates) {
    if (fileSet.has(c)) return c
  }
  return null
}

function formatBytes(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(2)} MB`
  return `${(bytes / 1024).toFixed(1)} KB`
}

function pruneAndOverrideStatic(outDir, allowlistPath, overrideDir) {
  const allowlist = new Set(JSON.parse(readFileSync(allowlistPath, 'utf8')).map(toPosix))
  const staticDir = join(outDir, 'static')
  let removedCount = 0
  let removedBytes = 0

  for (const rel of walkFiles(staticDir)) {
    if (!allowlist.has(rel)) {
      const full = join(staticDir, rel)
      removedBytes += statSync(full).size
      rmSync(full, { force: true })
      removedCount++
    }
  }

  let overriddenCount = 0
  if (existsSync(overrideDir)) {
    for (const rel of walkFiles(overrideDir)) {
      if (!allowlist.has(rel)) continue
      const src = join(overrideDir, rel)
      const dst = join(staticDir, rel)
      mkdirSync(dirname(dst), { recursive: true })
      copyFileSync(src, dst)
      overriddenCount++
    }
  }

  removeEmptyDirs(staticDir, false)
  return { removedCount, removedBytes, overriddenCount }
}

function rewriteAppJson(outDir) {
  const appJsonPath = join(outDir, 'app.json')
  if (!existsSync(appJsonPath)) {
    throw new Error(`Missing app.json in ${outDir}`)
  }
  const appJson = JSON.parse(readFileSync(appJsonPath, 'utf8'))

  const allPages = []
  const seen = new Set()
  const addPage = (pagePath) => {
    const clean = toPosix(pagePath).replace(/^\//, '')
    if (!seen.has(clean)) {
      seen.add(clean)
      allPages.push(clean)
    }
  }

  for (const p of appJson.pages || []) addPage(p)
  for (const sp of appJson.subPackages || appJson.subpackages || []) {
    const root = toPosix(sp.root).replace(/^\/|\/$/g, '')
    for (const p of sp.pages || []) addPage(`${root}/${p}`)
  }

  const tabDirs = new Set(
    (appJson.tabBar?.list || []).map((item) => {
      const clean = toPosix(item.pagePath).replace(/^\//, '')
      return clean.split('/').slice(0, 2).join('/')
    }),
  )

  const mainPages = []
  const subMap = new Map()

  for (const p of allPages) {
    const segs = p.split('/')
    const dir = segs.slice(0, 2).join('/')
    if (tabDirs.has(dir) || segs.length < 3) {
      mainPages.push(p)
    } else {
      const relPage = segs.slice(2).join('/')
      if (!subMap.has(dir)) subMap.set(dir, [])
      subMap.get(dir).push(relPage)
    }
  }

  const homeIdx = mainPages.indexOf('pages/home/index')
  if (homeIdx > 0) {
    mainPages.splice(homeIdx, 1)
    mainPages.unshift('pages/home/index')
  }

  const subPackages = [...subMap.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([root, pages]) => ({ root, pages }))

  delete appJson.subpackages
  appJson.pages = mainPages
  appJson.subPackages = subPackages
  appJson.lazyCodeLoading = 'requiredComponents'

  const existingPreloadRule = appJson.preloadRule && typeof appJson.preloadRule === 'object'
    ? appJson.preloadRule
    : {}
  const subRootsSet = new Set(subPackages.map((s) => s.root))
  const preloadRule = { ...existingPreloadRule }
  const homePreloads = ['pages/mall', 'pages/service'].filter((r) => subRootsSet.has(r))
  if (mainPages.includes('pages/home/index') && homePreloads.length > 0 && !preloadRule['pages/home/index']) {
    preloadRule['pages/home/index'] = { network: 'all', packages: homePreloads }
  }
  const discoverPreloads = ['pages/content'].filter((r) => subRootsSet.has(r))
  if (mainPages.includes('pages/discover/index') && discoverPreloads.length > 0 && !preloadRule['pages/discover/index']) {
    preloadRule['pages/discover/index'] = { network: 'all', packages: discoverPreloads }
  }
  const minePreloads = ['subpkg/mine'].filter((r) => subRootsSet.has(r))
  if (mainPages.includes('pages/mine/index') && minePreloads.length > 0 && !preloadRule['pages/mine/index']) {
    preloadRule['pages/mine/index'] = { network: 'all', packages: minePreloads }
  }
  appJson.preloadRule = preloadRule

  writeFileSync(appJsonPath, `${JSON.stringify(appJson, null, 2)}\n`, 'utf8')
  return appJson
}

function ensureProjectConfigSettings(outDir) {
  const projectConfigPath = join(outDir, 'project.config.json')
  if (!existsSync(projectConfigPath)) return false
  const config = JSON.parse(readFileSync(projectConfigPath, 'utf8'))
  config.setting = {
    ...(config.setting || {}),
    urlCheck: false,
    es6: false,
    enhance: false,
    postcss: false,
    minified: true,
    minifyJS: true,
    minifyWXSS: true,
    minifyWXML: true,
    ignoreUploadUnusedFiles: true,
    bigPackageSizeSupport: true,
  }
  writeFileSync(projectConfigPath, `${JSON.stringify(config, null, 2)}\n`, 'utf8')
  return true
}

function collectReachableFiles(outDir, fileSet, entries) {
  const visited = new Set()
  const queue = []

  const enqueueUnit = (base) => {
    for (const ext of UNIT_EXTS) {
      const f = `${base}${ext}`
      if (fileSet.has(f) && !visited.has(f)) {
        visited.add(f)
        queue.push(f)
      }
    }
  }

  const enqueueFile = (f) => {
    if (fileSet.has(f) && !visited.has(f)) {
      visited.add(f)
      queue.push(f)
    }
  }

  for (const e of entries) enqueueUnit(e)

  while (queue.length > 0) {
    const cur = queue.shift()
    const full = join(outDir, cur)
    if (cur.endsWith('.json')) {
      let json
      try {
        json = JSON.parse(readFileSync(full, 'utf8'))
      } catch {
        continue
      }
      for (const spec of Object.values(json.usingComponents || {})) {
        if (typeof spec !== 'string' || !isLocalSpecifier(spec)) continue
        const compBase = resolveComponentBase(fileSet, cur, spec)
        if (compBase) enqueueUnit(compBase)
      }
    } else if (cur.endsWith('.js')) {
      const text = readFileSync(full, 'utf8')
      REQUIRE_RE.lastIndex = 0
      let match
      while ((match = REQUIRE_RE.exec(text)) !== null) {
        const spec = match[2]
        if (!isLocalSpecifier(spec)) continue
        const target = resolveJsTarget(fileSet, cur, spec)
        if (target) enqueueFile(target)
      }
    } else if (cur.endsWith('.wxss')) {
      const text = readFileSync(full, 'utf8')
      IMPORT_CSS_RE.lastIndex = 0
      let match
      while ((match = IMPORT_CSS_RE.exec(text)) !== null) {
        const spec = match[2]
        if (!isLocalSpecifier(spec)) continue
        const target = resolveCssTarget(fileSet, cur, spec)
        if (target) enqueueFile(target)
      }
    }
  }

  return visited
}

function rewriteFileForPackage(oldRel, newRel, targetPkg, raw, fileSet, subOnlyFileSet) {
  if (oldRel.endsWith('.json')) {
    let json
    try {
      json = JSON.parse(raw)
    } catch {
      return null
    }
    if (!json.usingComponents || typeof json.usingComponents !== 'object') return null
    let changed = false
    const nextComponents = {}
    for (const [name, spec] of Object.entries(json.usingComponents)) {
      if (typeof spec === 'string' && isLocalSpecifier(spec)) {
        const oldBase = resolveComponentBase(fileSet, oldRel, spec)
        if (oldBase) {
          const oldUnitFile = UNIT_EXTS.map((ext) => `${oldBase}${ext}`).find((f) => fileSet.has(f))
          if (oldUnitFile) {
            const isSubOnly = subOnlyFileSet.has(oldUnitFile)
            const newBase = isSubOnly ? `${targetPkg}/_sub/${oldBase}` : oldBase
            if (newRel !== oldRel || isSubOnly) {
              const nextSpec = makeRelative(newRel, newBase)
              if (nextSpec !== spec) changed = true
              nextComponents[name] = nextSpec
              continue
            }
          }
        }
      }
      nextComponents[name] = spec
    }
    if (changed) {
      json.usingComponents = nextComponents
      return `${JSON.stringify(json, null, 2)}\n`
    }
    return null
  }

  if (oldRel.endsWith('.js')) {
    let changed = false
    const next = raw.replace(REQUIRE_RE, (whole, quote, spec) => {
      if (!isLocalSpecifier(spec)) return whole
      const oldTarget = resolveJsTarget(fileSet, oldRel, spec)
      if (!oldTarget) return whole
      const isSubOnly = subOnlyFileSet.has(oldTarget)
      const newTarget = isSubOnly ? `${targetPkg}/_sub/${oldTarget}` : oldTarget
      if (newRel === oldRel && !isSubOnly) return whole
      let nextSpec = makeRelative(newRel, newTarget)
      if (!spec.endsWith('.js') && nextSpec.endsWith('.js')) {
        nextSpec = nextSpec.slice(0, -3)
      }
      if (nextSpec !== spec) {
        changed = true
        return `require(${quote}${nextSpec}${quote})`
      }
      return whole
    })
    return changed ? next : null
  }

  if (oldRel.endsWith('.wxss')) {
    let changed = false
    const next = raw.replace(IMPORT_CSS_RE, (whole, quote, spec) => {
      if (!isLocalSpecifier(spec)) return whole
      const oldTarget = resolveCssTarget(fileSet, oldRel, spec)
      if (!oldTarget) return whole
      const isSubOnly = subOnlyFileSet.has(oldTarget)
      const newTarget = isSubOnly ? `${targetPkg}/_sub/${oldTarget}` : oldTarget
      if (newRel === oldRel && !isSubOnly) return whole
      const nextSpec = makeRelative(newRel, newTarget)
      if (nextSpec !== spec) {
        changed = true
        return `@import ${quote}${nextSpec}${quote}`
      }
      return whole
    })
    return changed ? next : null
  }

  return null
}

// WeChat loads this entry implicitly when tabBar.custom is enabled.
function mainEntries(appJson) {
  const entries = ['app', ...(appJson.pages || [])]
  if (appJson.tabBar?.custom) entries.push('custom-tab-bar/index')
  return entries
}

function relocateSubpackageExclusiveFiles(outDir, appJson) {
  const allFiles = walkFiles(outDir).filter((f) => !f.startsWith('static/'))
  const fileSet = new Set(allFiles)
  const subRoots = appJson.subPackages.map((sp) => sp.root)

  const buckets = new Map()
  buckets.set('MAIN', mainEntries(appJson))
  for (const sp of appJson.subPackages) {
    buckets.set(
      sp.root,
      sp.pages.map((p) => `${sp.root}/${p}`),
    )
  }

  const fileOwners = new Map()
  for (const [bucket, entries] of buckets.entries()) {
    const reachable = collectReachableFiles(outDir, fileSet, entries)
    for (const f of reachable) {
      if (!fileOwners.has(f)) fileOwners.set(f, new Set())
      fileOwners.get(f).add(bucket)
    }
  }

  // Group files by unit base so component sibling files move/delete atomically.
  const units = new Map()
  for (const f of allFiles) {
    const isUnitFile = UNIT_EXTS.some((ext) => f.endsWith(ext))
    const key = isUnitFile ? stripUnitExt(f) : f
    if (!units.has(key)) units.set(key, [])
    units.get(key).push(f)
  }

  const deadFileSet = new Set()
  const subOnlyFileSet = new Set()
  const copyTargetsByFile = new Map() // oldRel -> string[] (target subpackage roots)

  for (const files of units.values()) {
    if (files.some((f) => !f.includes('/'))) continue
    // Only remove or distribute units sitting inside MAIN.
    if (files.some((f) => findPackageOf(f, subRoots) !== 'MAIN')) continue

    const unionOwners = new Set()
    for (const f of files) {
      const owners = fileOwners.get(f)
      if (owners) {
        for (const o of owners) unionOwners.add(o)
      }
    }

    if (unionOwners.size === 0) {
      for (const f of files) deadFileSet.add(f)
      continue
    }

    if (unionOwners.has('MAIN')) continue

    const targets = [...unionOwners].sort()
    for (const f of files) {
      subOnlyFileSet.add(f)
      copyTargetsByFile.set(f, targets)
    }
  }

  if (deadFileSet.size === 0 && subOnlyFileSet.size === 0) {
    return { movedFiles: 0, movedBytes: 0, distributedFiles: 0, removedDeadFiles: 0, removedDeadBytes: 0 }
  }

  // Pre-read raw contents of files we need to rewrite or copy before deleting originals.
  const existingSubRewrites = new Map()
  const copiesToWrite = []

  if (subOnlyFileSet.size > 0) {
    for (const oldRel of allFiles) {
      const pkg = findPackageOf(oldRel, subRoots)
      if (pkg === 'MAIN') continue
      if (!/\.(json|js|wxss)$/.test(oldRel)) continue
      const raw = readFileSync(join(outDir, oldRel), 'utf8')
      const next = rewriteFileForPackage(oldRel, oldRel, pkg, raw, fileSet, subOnlyFileSet)
      if (next !== null) existingSubRewrites.set(oldRel, next)
    }

    for (const [oldRel, targets] of copyTargetsByFile.entries()) {
      const full = join(outDir, oldRel)
      const isTextRewritable = /\.(json|js|wxss)$/.test(oldRel)
      const rawText = isTextRewritable ? readFileSync(full, 'utf8') : null
      for (const targetPkg of targets) {
        const newRel = `${targetPkg}/_sub/${oldRel}`
        if (isTextRewritable) {
          const rewritten = rewriteFileForPackage(oldRel, newRel, targetPkg, rawText, fileSet, subOnlyFileSet)
          copiesToWrite.push({ src: full, dst: join(outDir, newRel), text: rewritten !== null ? rewritten : rawText })
        } else {
          copiesToWrite.push({ src: full, dst: join(outDir, newRel), text: null })
        }
      }
    }
  }

  for (const [rel, content] of existingSubRewrites.entries()) {
    writeFileSync(join(outDir, rel), content, 'utf8')
  }

  for (const item of copiesToWrite) {
    mkdirSync(dirname(item.dst), { recursive: true })
    if (item.text !== null) writeFileSync(item.dst, item.text, 'utf8')
    else copyFileSync(item.src, item.dst)
  }

  let movedBytes = 0
  for (const oldRel of subOnlyFileSet) {
    const full = join(outDir, oldRel)
    movedBytes += statSync(full).size
    rmSync(full, { force: true })
  }

  let removedDeadBytes = 0
  for (const oldRel of deadFileSet) {
    const full = join(outDir, oldRel)
    removedDeadBytes += statSync(full).size
    rmSync(full, { force: true })
  }

  removeEmptyDirs(outDir, true)
  return {
    movedFiles: subOnlyFileSet.size,
    movedBytes,
    distributedFiles: copiesToWrite.length,
    removedDeadFiles: deadFileSet.size,
    removedDeadBytes,
  }
}

function checkComponentTags(wxml, config, appJson, rel, errors) {
  const markup = wxml.replace(/<!--[\s\S]*?-->|<wxs\b[^>]*>[\s\S]*?<\/wxs>/g, '')
  const tags = new Set(Array.from(markup.matchAll(/<([a-zA-Z][\w-]*)(?=[\s/>])/g), m => m[1]))
  for (const tag of tags) {
    if (WXML_DIRECTIVES.has(tag) || isMiniProgramNativeTag(tag)) continue
    if (config.usingComponents?.[tag] || appJson.usingComponents?.[tag] ||
        Object.hasOwn(config.componentGenerics || {}, tag)) continue
    errors.push(`Unregistered <${tag}> in ${rel}: missing usingComponents["${tag}"]`)
  }
}

export function verifyMpWeixinBundle(outDir, options = {}) {
  const { checkBudgets = true } = options
  const appJsonPath = join(outDir, 'app.json')
  if (!existsSync(appJsonPath)) {
    throw new Error(`Missing app.json in ${outDir}`)
  }
  const appJson = JSON.parse(readFileSync(appJsonPath, 'utf8'))
  const subPackages = appJson.subPackages || appJson.subpackages || []
  const subRoots = subPackages.map((sp) => toPosix(sp.root).replace(/^\/|\/$/g, ''))

  const allFiles = walkFiles(outDir)
  const fileSet = new Set(allFiles)
  const errors = []
  if (appJson.tabBar?.custom) {
    for (const ext of ['js', 'json', 'wxml']) {
      const file = 'custom-tab-bar/index.' + ext
      if (!fileSet.has(file)) errors.push('Missing custom tab bar component: ' + file)
    }
  }
  const missingStaticWarnings = new Set()

  for (const rel of allFiles) {
    if (rel.startsWith('static/')) continue
    const pkg = findPackageOf(rel, subRoots)
    const full = join(outDir, rel)

    if (rel.endsWith('.json')) {
      let json
      try {
        json = JSON.parse(readFileSync(full, 'utf8'))
      } catch (err) {
        errors.push(`Invalid JSON: ${rel} (${err.message})`)
        continue
      }
      const wxml = rel.slice(0, -5) + '.wxml'
      if (fileSet.has(wxml)) {
        checkComponentTags(readFileSync(join(outDir, wxml), 'utf8'), json, appJson, wxml, errors)
      }
      for (const [name, spec] of Object.entries(json.usingComponents || {})) {
        if (typeof spec !== 'string' || !isLocalSpecifier(spec)) continue
        const compBase = resolveComponentBase(fileSet, rel, spec)
        if (!compBase) {
          errors.push(`Dangling usingComponents["${name}"] in ${rel}: ${spec}`)
          continue
        }
        for (const ext of ['.js', '.json', '.wxml']) {
          if (!fileSet.has(compBase + ext)) errors.push(`Missing ${compBase}${ext} for <${name}> in ${rel}`)
        }
        const targetFile = `${compBase}.json`
        const targetPkg = findPackageOf(targetFile, subRoots)
        if (targetPkg !== 'MAIN' && targetPkg !== pkg) {
          errors.push(`Cross-package component ref: ${rel} (${pkg}) -> ${targetFile} (${targetPkg})`)
        }
      }
    } else if (rel.endsWith('.js')) {
      const text = readFileSync(full, 'utf8')
      REQUIRE_RE.lastIndex = 0
      let match
      while ((match = REQUIRE_RE.exec(text)) !== null) {
        const spec = match[2]
        if (!isLocalSpecifier(spec)) continue
        const target = resolveJsTarget(fileSet, rel, spec)
        if (!target) {
          errors.push(`Dangling require in ${rel}: ${spec}`)
          continue
        }
        const targetPkg = findPackageOf(target, subRoots)
        if (targetPkg !== 'MAIN' && targetPkg !== pkg) {
          errors.push(`Cross-package require: ${rel} (${pkg}) -> ${target} (${targetPkg})`)
        }
      }
    } else if (rel.endsWith('.wxss')) {
      const text = readFileSync(full, 'utf8')
      IMPORT_CSS_RE.lastIndex = 0
      let match
      while ((match = IMPORT_CSS_RE.exec(text)) !== null) {
        const spec = match[2]
        if (!isLocalSpecifier(spec)) continue
        const target = resolveCssTarget(fileSet, rel, spec)
        if (!target) {
          errors.push(`Dangling @import in ${rel}: ${spec}`)
          continue
        }
        const targetPkg = findPackageOf(target, subRoots)
        if (targetPkg !== 'MAIN' && targetPkg !== pkg) {
          errors.push(`Cross-package @import: ${rel} (${pkg}) -> ${target} (${targetPkg})`)
        }
      }
    }

    if (/\.(js|wxml|wxss|json)$/.test(rel)) {
      const text = readFileSync(full, 'utf8')
      const staticRe = /\/static\/([A-Za-z0-9_./-]+\.(?:png|jpg|jpeg|webp|svg|gif|mp4))/g
      let sm
      while ((sm = staticRe.exec(text)) !== null) {
        const assetRel = `static/${sm[1]}`
        if (!fileSet.has(assetRel)) {
          missingStaticWarnings.add(assetRel)
        }
      }
    }
  }

  let mainBytes = 0
  let mainStaticBytes = 0
  let mainCodeBytes = 0
  let totalBytes = 0
  const subBytes = new Map(subRoots.map((r) => [r, 0]))

  for (const rel of allFiles) {
    const sz = statSync(join(outDir, rel)).size
    totalBytes += sz
    const pkg = findPackageOf(rel, subRoots)
    if (pkg === 'MAIN') {
      mainBytes += sz
      if (rel.startsWith('static/')) mainStaticBytes += sz
      else mainCodeBytes += sz
    } else {
      subBytes.set(pkg, (subBytes.get(pkg) || 0) + sz)
    }
  }

  // Code Quality gates (aligned with WeChat DevTools Code Quality panel)
  const codeFiles = allFiles.filter((f) => !f.startsWith('static/'))
  const codeFileSet = new Set(codeFiles)
  const mainReach = collectReachableFiles(outDir, codeFileSet, mainEntries(appJson))
  const allReach = new Set(mainReach)
  for (const sp of subPackages) {
    const root = toPosix(sp.root).replace(/^\/|\/$/g, '')
    const entries = (sp.pages || []).map((p) => `${root}/${p}`)
    for (const f of collectReachableFiles(outDir, codeFileSet, entries)) {
      allReach.add(f)
    }
  }
  const unusedMainJs = []
  const unusedMainCompUnits = new Set()
  const deadFiles = []
  for (const rel of codeFiles) {
    if (!rel.includes('/')) continue
    const pkg = findPackageOf(rel, subRoots)
    if (pkg === 'MAIN' && !mainReach.has(rel)) {
      if (rel.endsWith('.js')) unusedMainJs.push(rel)
      else if (/\.(json|wxml|wxss)$/.test(rel)) unusedMainCompUnits.add(stripUnitExt(rel))
    }
    if (!allReach.has(rel)) {
      deadFiles.push(rel)
    }
  }

  const projectConfigPath = join(outDir, 'project.config.json')
  let minifyJsOk = false
  let minifySettingSummary = 'missing project.config.json'
  if (existsSync(projectConfigPath)) {
    const pc = JSON.parse(readFileSync(projectConfigPath, 'utf8'))
    const st = pc.setting || {}
    minifyJsOk = st.minifyJS === true && st.minified === true && st.minifyWXSS === true && st.minifyWXML === true
    minifySettingSummary = `minifyJS=${st.minifyJS}, minified=${st.minified}, minifyWXSS=${st.minifyWXSS}, minifyWXML=${st.minifyWXML}`
  }

  const sortedSubs = [...subBytes.entries()].sort((a, b) => b[1] - a[1])
  const largestSub = sortedSubs[0] || ['(none)', 0]

  console.log('\n=== mp-weixin Bundle Report ===')
  console.log(`Main package : ${formatBytes(mainBytes)} (code ${formatBytes(mainCodeBytes)} + static ${formatBytes(mainStaticBytes)}) [code-quality limit 1.50 MB]`)
  console.log(`Subpackages  : ${sortedSubs.length} (largest: ${largestSub[0]} = ${formatBytes(largestSub[1])}) [limit 2.00 MB each]`)
  for (const [root, sz] of sortedSubs) {
    console.log(`  - ${root.padEnd(20)} ${formatBytes(sz).padStart(9)}`)
  }
  console.log(`Total bundle : ${formatBytes(totalBytes)} [limit 20.00 MB]`)
  console.log(`Integrity    : ${errors.length} error(s)`)
  console.log(`Code Quality : unused-by-main JS: ${unusedMainJs.length}, unused-by-main components: ${unusedMainCompUnits.size}, dead files: ${deadFiles.length}, ${minifySettingSummary}`)

  if (missingStaticWarnings.size > 0) {
    console.warn(`Warning: ${missingStaticWarnings.size} /static/... reference(s) not present in dist/static (add to mp-asset-allowlist.json if needed at runtime):`)
    for (const w of [...missingStaticWarnings].sort()) {
      console.warn(`  ! ${w}`)
    }
  }

  if (checkBudgets) {
    if (mainBytes > MAX_MAIN_BYTES) {
      errors.push(`Main package exceeds 2 MB limit: ${formatBytes(mainBytes)}`)
    }
    if (mainBytes > CODE_QUALITY_MAX_MAIN_BYTES) {
      errors.push(`Main package exceeds 1.50 MB code quality limit: ${formatBytes(mainBytes)}`)
    }
    for (const [root, sz] of sortedSubs) {
      if (sz > MAX_SUB_BYTES) {
        errors.push(`Subpackage "${root}" exceeds 2 MB limit: ${formatBytes(sz)}`)
      }
    }
    if (totalBytes > MAX_TOTAL_BYTES) {
      errors.push(`Total bundle exceeds 20 MB limit: ${formatBytes(totalBytes)}`)
    }
    if (unusedMainJs.length > 0) {
      errors.push(`Main package has ${unusedMainJs.length} unused-by-main JS file(s): ${unusedMainJs.slice(0, 10).join(', ')}`)
    }
    if (unusedMainCompUnits.size > 0) {
      errors.push(`Main package has ${unusedMainCompUnits.size} unused-by-main component unit(s): ${[...unusedMainCompUnits].slice(0, 10).join(', ')}`)
    }
    if (deadFiles.length > 0) {
      errors.push(`Bundle has ${deadFiles.length} unreachable dead file(s): ${deadFiles.slice(0, 10).join(', ')}`)
    }
    if (!minifyJsOk) {
      errors.push(`project.config.json minification settings incomplete (${minifySettingSummary})`)
    }
  }

  if (errors.length > 0) {
    throw new Error(`mp-weixin bundle verification failed:\n- ${errors.join('\n- ')}`)
  }

  return {
    mainBytes,
    mainCodeBytes,
    mainStaticBytes,
    totalBytes,
    subPackages: Object.fromEntries(sortedSubs),
    largestSub: { root: largestSub[0], bytes: largestSub[1] },
    errors,
    missingStaticWarnings: [...missingStaticWarnings],
  }
}

export function optimizeMpWeixinBundle(outDir, options = {}) {
  const allowlistPath = options.allowlistPath || defaultAllowlistPath
  const overrideDir = options.overrideDir || defaultOverrideDir

  const staticStats = pruneAndOverrideStatic(outDir, allowlistPath, overrideDir)
  console.log(
    `[mp-weixin] Static assets pruned: removed ${staticStats.removedCount} file(s) (${formatBytes(staticStats.removedBytes)}), applied ${staticStats.overriddenCount} compressed override(s).`,
  )

  const appJson = rewriteAppJson(outDir)
  console.log(
    `[mp-weixin] app.json configured: ${appJson.pages.length} main page(s), ${appJson.subPackages.length} subpackage(s), lazyCodeLoading=${appJson.lazyCodeLoading}.`,
  )

  if (ensureProjectConfigSettings(outDir)) {
    console.log(
      '[mp-weixin] project.config.json settings enforced: es6=false, enhance=false, minified=true, minifyJS=true, minifyWXSS=true, minifyWXML=true, ignoreUploadUnusedFiles=true.',
    )
  }

  const moveStats = relocateSubpackageExclusiveFiles(outDir, appJson)
  console.log(
    `[mp-weixin] Subpackage isolation: removed ${moveStats.removedDeadFiles} dead file(s) (${formatBytes(moveStats.removedDeadBytes)}), moved ${moveStats.movedFiles} subpackage-only file(s) (${formatBytes(moveStats.movedBytes)}) out of MAIN into ${moveStats.distributedFiles} _sub/ copy(ies).`,
  )

  return verifyMpWeixinBundle(outDir, { checkBudgets: true })
}

const isDirectRun =
  process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))

if (isDirectRun) {
  const targetDir = resolve(process.argv[2] || join(scriptDir, '..', 'dist', 'build', 'mp-weixin'))
  optimizeMpWeixinBundle(targetDir)
}
