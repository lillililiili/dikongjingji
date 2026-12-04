import type { ComponentPublicInstance } from 'vue'

// App-Plus draws the video above the WebView. Attach touch input to the same native page,
// inside the picture between the host, the side controls and the pinned item or comments.
export function listenOnNativePicture(
  component: ComponentPublicInstance,
  roomId: string,
  swipe: (dx: number, dy: number) => void,
): () => void {
  const pages = getCurrentPages()
  const page = pages[pages.length - 1] as { $getAppWebview?: () => PlusWebviewWebviewObject } | undefined
  const webview = page?.$getAppWebview?.()
  const NativeView = plus.nativeObj.View
  if (!webview || !NativeView) return () => {}
  let surface: PlusNativeObjView | undefined
  let disposed = false
  const layout = uni.createSelectorQuery().in(component)
  for (const selector of ['.room__pills', '.room__side', '.room__pin', '.room__chat']) {
    layout.select(selector).boundingClientRect()
  }
  layout.exec(([header, side, pin, chat]) => {
    if (disposed || !header || !side || !chat) return
    const height = Math.min(pin?.top ?? chat.top, chat.top) - header.bottom
    if (height <= 0 || side.left <= 0) return
    surface = new NativeView(`live-gesture-${roomId}`, {
      position: 'absolute', left: '0px', top: `${header.bottom}px`, width: `${side.left}px`, height: `${height}px`,
      backgroundColor: 'rgba(0,0,0,0)',
    })
    let start: { clientX: number; clientY: number } | null = null
    surface.addEventListener('touchstart', (point) => { start = point })
    surface.addEventListener('touchend', (point) => {
      if (start) swipe(point.clientX - start.clientX, point.clientY - start.clientY)
      start = null
    })
    webview.append(surface)
  })
  return () => {
    disposed = true
    surface?.close()
  }
}
