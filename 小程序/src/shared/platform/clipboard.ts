export interface CopyTextOptions {
  toastTitle?: string
  showToast?: boolean
}

export function copyText(data: string, options: CopyTextOptions = {}): Promise<boolean> {
  if (typeof uni === 'undefined' || typeof uni.setClipboardData !== 'function') {
    return Promise.resolve(false)
  }
  const showToast = options.showToast ?? true
  return new Promise((resolve) => {
    uni.setClipboardData({
      data,
      showToast: options.toastTitle ? false : showToast,
      success: () => {
        if (options.toastTitle && typeof uni.showToast === 'function') {
          uni.showToast({ title: options.toastTitle, icon: 'none' })
        }
        resolve(true)
      },
      fail: () => resolve(false),
    })
  })
}

/**
 * Only call from explicit user-initiated actions; never invoke on cold/warm launch.
 */
export function readClipboardText(): Promise<string | null> {
  if (typeof uni === 'undefined' || typeof uni.getClipboardData !== 'function') {
    return Promise.resolve(null)
  }
  return new Promise((resolve) => {
    uni.getClipboardData({
      success: (result) => resolve(typeof result?.data === 'string' ? result.data : null),
      fail: () => resolve(null),
    })
  })
}
