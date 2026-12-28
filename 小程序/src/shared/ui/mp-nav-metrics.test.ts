import { afterEach, describe, expect, it, vi } from 'vitest'

import { mpFloatBackStyle, mpFloatShareStyle, mpHeaderBarStyle } from './mp-nav-metrics'

describe('WeChat detail navigation', () => {
  afterEach(() => { vi.unstubAllGlobals() })

  it.each([
    [320, 20, 24, 32, 225],
    [375, 44, 48, 32, 278],
    [430, 59, 63, 32, 332],
  ])('aligns controls and leaves 8px before the capsule at width %i', (windowWidth, statusBarHeight, top, height, left) => {
    vi.stubGlobal('uni', {
      getWindowInfo: () => ({ windowWidth, statusBarHeight }),
      getMenuButtonBoundingClientRect: () => ({ top, height, bottom: top + height, left }),
    })
    const back = mpFloatBackStyle()
    const share = mpFloatShareStyle()
    expect(back).toEqual({ top: top + 'px', height: height + 'px' })
    expect(share).toEqual({ ...back, right: (windowWidth - left + 8) + 'px' })
    expect(mpHeaderBarStyle()).toEqual({
      paddingTop: back.top, minHeight: (top + height + 8) + 'px', paddingRight: share.right,
    })
  })

  it('reserves capsule space when WeChat cannot return the bounds yet', () => {
    vi.stubGlobal('uni', {
      getWindowInfo: () => ({ windowWidth: 320, statusBarHeight: 20 }),
      getMenuButtonBoundingClientRect: () => { throw new Error('not ready') },
    })
    expect(mpFloatShareStyle()).toEqual({ top: '24px', height: '32px', right: '103px' })
  })
})
