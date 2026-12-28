// 仅在网页内读取像素。二维码不会作为商品照片上传。
export function drawFrame(source: HTMLVideoElement | HTMLImageElement, limit: number, square = false) {
  const w = source instanceof HTMLVideoElement ? source.videoWidth : source.naturalWidth
  const h = source instanceof HTMLVideoElement ? source.videoHeight : source.naturalHeight
  if (!w || !h) throw new Error('图像尚未就绪')
  // 视频使用 object-fit: cover。快门只保留用户实际看见的取景范围。
  const ratio = square ? 1 : source instanceof HTMLVideoElement && source.clientHeight && source.clientWidth
    ? source.clientWidth / source.clientHeight : w / h
  const width = Math.min(w, h * ratio)
  const height = Math.min(h, w / ratio)
  const scale = Math.min(1, limit / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('暂时无法读取图像')
  context.drawImage(source, (w - width) / 2, (h - height) / 2, width, height, 0, 0, canvas.width, canvas.height)
  return context
}

export async function decodeQr(source: HTMLVideoElement | HTMLImageElement) {
  const { default: jsQR } = await import('jsqr')
  const live = source instanceof HTMLVideoElement
  const ctx = drawFrame(source, live ? 600 : 1600, live)
  const { width, height } = ctx.canvas
  const pixels = ctx.getImageData(0, 0, width, height)
  return jsQR(pixels.data, width, height, { inversionAttempts: live ? 'dontInvert' : 'attemptBoth' })?.data
}

export async function readQrImage(path: string) {
  try {
    const image = new Image()
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = () => reject(new Error('无法读取所选图片'))
      image.src = path
    })
    return await decodeQr(image)
  } finally {
    if (path.startsWith('blob:')) URL.revokeObjectURL(path)
  }
}
