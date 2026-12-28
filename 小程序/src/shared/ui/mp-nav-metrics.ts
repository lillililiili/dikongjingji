import { readWindowInfo } from '../platform/runtime-info'

export interface MpNavMetrics {
  statusBarHeight: number
  capsuleTop: number
  capsuleHeight: number
  capsuleBottom: number
  capsuleGap: number
  navBarHeight: number
  capsuleRightInset: number
  belowCapsuleTop: number
}

function readWeixinNavMetrics(): MpNavMetrics | null {
  if (typeof uni === 'undefined' || typeof uni.getMenuButtonBoundingClientRect !== 'function') {
    return null
  }
  const windowInfo = readWindowInfo()
  let menu: { top?: number; height?: number; bottom?: number; left?: number } = {}
  try {
    menu = uni.getMenuButtonBoundingClientRect() || {}
  } catch {
    menu = {}
  }
  const statusBarHeight = Math.round(windowInfo.statusBarHeight || 20)
  const capsuleTop = Math.round(menu.top || statusBarHeight + 4)
  const capsuleHeight = Math.round(menu.height || 32)
  const capsuleBottom = Math.round(menu.bottom || capsuleTop + capsuleHeight)
  const capsuleGap = Math.max(4, capsuleTop - statusBarHeight)
  const navBarHeight = capsuleHeight + capsuleGap * 2
  const windowWidth = Math.round(windowInfo.windowWidth || 375)
  const menuLeft = typeof menu.left === 'number' && menu.left > 0 ? menu.left : windowWidth - 95
  const capsuleRightInset = Math.max(0, Math.round(windowWidth - menuLeft + 8))
  const belowCapsuleTop = capsuleBottom + 8
  return {
    statusBarHeight,
    capsuleTop,
    capsuleHeight,
    capsuleBottom,
    capsuleGap,
    navBarHeight,
    capsuleRightInset,
    belowCapsuleTop,
  }
}

// Recompute safely on demand instead of assuming fixed constants so every
// iPhone notch / Dynamic Island / Android hole-punch / compact screen matches
// the native WeChat capsule button bounds.
export function getMpNavMetrics(): MpNavMetrics | null {
  // #ifdef MP-WEIXIN
  return readWeixinNavMetrics()
  // #endif
  // #ifndef MP-WEIXIN
  return null
  // #endif
}

export function mpStatusBarStyle(): Record<string, string> {
  const m = getMpNavMetrics()
  return m ? { paddingTop: `${m.statusBarHeight}px` } : {}
}

export function mpCapsuleBarStyle(): Record<string, string> {
  const m = getMpNavMetrics()
  return m ? { minHeight: `${m.navBarHeight}px`, paddingRight: `${m.capsuleRightInset}px` } : {}
}

export function mpHomeHeaderStyle(): Record<string, string> {
  const m = getMpNavMetrics()
  return m ? { paddingTop: `${m.capsuleTop}px` } : {}
}

export function mpHomeChannelRowStyle(): Record<string, string> {
  const m = getMpNavMetrics()
  return m ? { minHeight: `${m.capsuleHeight}px`, paddingRight: `${m.capsuleRightInset}px` } : {}
}

export function mpBelowCapsuleStyle(extra = 0): Record<string, string> {
  const m = getMpNavMetrics()
  return m ? { paddingTop: `${m.belowCapsuleTop + extra}px` } : {}
}

export function mpFixedCapsuleTopStyle(extra = 0): Record<string, string> {
  const m = getMpNavMetrics()
  return m ? { top: `${m.belowCapsuleTop + extra}px` } : {}
}

export function mpHeaderBarStyle(): Record<string, string> {
  const m = getMpNavMetrics()
  return m
    ? {
        paddingTop: `${m.capsuleTop}px`,
        minHeight: `${m.capsuleBottom + 8}px`,
        paddingRight: `${m.capsuleRightInset}px`,
      }
    : {}
}

export function mpFloatNavBarStyle(): Record<string, string> {
  const m = getMpNavMetrics()
  return m
    ? {
        top: `${m.capsuleTop}px`,
        right: `${m.capsuleRightInset}px`,
        minHeight: `${m.capsuleHeight}px`,
        alignItems: 'center',
      }
    : {}
}

export function mpFloatBackStyle(): Record<string, string> {
  const m = getMpNavMetrics()
  return m
    ? {
        top: `${m.capsuleTop}px`,
        height: `${m.capsuleHeight}px`,
      }
    : {}
}

export function mpFloatShareStyle(): Record<string, string> {
  const m = getMpNavMetrics()
  return m
    ? {
        top: `${m.capsuleTop}px`,
        right: `${m.capsuleRightInset}px`,
        height: `${m.capsuleHeight}px`,
      }
    : {}
}

export function mpHeadBackingStripStyle(): Record<string, string> {
  const m = getMpNavMetrics()
  return m ? { height: `${m.capsuleBottom + 8}px` } : {}
}
