import { openContentOrAuthorPage, type StackPageEntry } from '@/app-shell/navigation/content-stack-navigation'

export const CREATOR_MINE_PATH = '/pages/content/my-videos'
export const CREATOR_VIDEO_PUBLISH_PATH = '/pages/content/publish'
export const CREATOR_KNOWLEDGE_WRITE_PATH = '/pages/content/write'

const CREATOR_CHAIN_PATHS = new Set<string>([
  CREATOR_MINE_PATH,
  CREATOR_VIDEO_PUBLISH_PATH,
  CREATOR_KNOWLEDGE_WRITE_PATH,
])

export interface PendingCreatorSubmission {
  knowledge: boolean
  toast: string
}

let pendingSubmission: PendingCreatorSubmission | null = null

export function creatorMineUrl(knowledge: boolean): string {
  return knowledge ? `${CREATOR_MINE_PATH}?type=knowledge` : CREATOR_MINE_PATH
}

function resolveStackPagePath(page: StackPageEntry | undefined): string {
  const fullPath = page?.$page?.fullPath ?? page?.$route?.fullPath
  if (typeof fullPath === 'string' && fullPath.trim()) {
    const rawPath = fullPath.trim().split('?')[0] ?? ''
    return rawPath.startsWith('/') ? rawPath : `/${rawPath}`
  }
  const route = page?.route?.trim().replace(/^\/+/, '')
  return route ? `/${route}` : ''
}

function findEarliestMineInTrailingCreatorStack(pages: readonly StackPageEntry[]): number {
  let earliest = -1
  for (let i = pages.length - 2; i >= 0; i -= 1) {
    const path = resolveStackPagePath(pages[i])
    if (!CREATOR_CHAIN_PATHS.has(path)) break
    if (path === CREATOR_MINE_PATH) earliest = i
  }
  return earliest
}

function redirectToMine(knowledge: boolean, toast: string, fallbackToast: string): void {
  uni.redirectTo({
    url: creatorMineUrl(knowledge),
    success: () => uni.showToast({ title: toast, icon: 'none' }),
    fail: () => uni.showToast({ title: fallbackToast, icon: 'none' }),
  })
}

export function openCreatorEditorFromMine(knowledge: boolean): void {
  openContentOrAuthorPage(knowledge ? CREATOR_KNOWLEDGE_WRITE_PATH : CREATOR_VIDEO_PUBLISH_PATH)
}

export function openCreatorMineFromEditor(knowledge: boolean): void {
  openContentOrAuthorPage(creatorMineUrl(knowledge), { returnTargets: [] })
}

export function finishCreatorSubmission(options: {
  knowledge: boolean
  toast: string
  fallbackToast: string
}): void {
  const pages = getCurrentPages() as StackPageEntry[]
  const earliestMine = findEarliestMineInTrailingCreatorStack(pages)
  if (earliestMine >= 0) {
    const delta = pages.length - 1 - earliestMine
    pendingSubmission = { knowledge: options.knowledge, toast: options.toast }
    uni.navigateBack({
      delta,
      fail: () => {
        pendingSubmission = null
        redirectToMine(options.knowledge, options.toast, options.fallbackToast)
      },
    })
    return
  }
  redirectToMine(options.knowledge, options.toast, options.fallbackToast)
}

export function consumeCreatorSubmission(): PendingCreatorSubmission | null {
  const current = pendingSubmission
  pendingSubmission = null
  return current
}
