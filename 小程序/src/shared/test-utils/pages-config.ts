export interface PageConfigEntry {
  path: string
  style?: Record<string, unknown>
}

export interface SubPackageConfigEntry {
  root: string
  pages: PageConfigEntry[]
}

export interface PagesConfigShape {
  pages: PageConfigEntry[]
  subPackages?: SubPackageConfigEntry[]
  subpackages?: SubPackageConfigEntry[]
}

/**
 * Flattens both main-package `pages` and `subPackages` entries into full page objects
 * whose `path` matches the runtime route without a leading slash (e.g. `subpkg/mine/orders`).
 */
export function getAllPages(config: PagesConfigShape): PageConfigEntry[] {
  const result: PageConfigEntry[] = [...(config.pages ?? [])]
  for (const sp of config.subPackages ?? config.subpackages ?? []) {
    const root = sp.root.replace(/^\/|\/$/g, '')
    for (const p of sp.pages ?? []) {
      result.push({
        ...p,
        path: `${root}/${p.path.replace(/^\//, '')}`,
      })
    }
  }
  return result
}

export function getAllPagePaths(config: PagesConfigShape): string[] {
  return getAllPages(config).map((p) => p.path)
}
