interface Point { longitude: number; latitude: number }
interface Pixel { x: number; y: number }

function project(point: Point, zoom: number): Pixel {
  const size = 256 * 2 ** zoom
  const phi = Math.max(-85, Math.min(85, point.latitude)) * Math.PI / 180
  return { x: (point.longitude + 180) / 360 * size, y: (1 - Math.asinh(Math.tan(phi)) / Math.PI) / 2 * size }
}

function unproject(pixel: Pixel, zoom: number): Point {
  const size = 256 * 2 ** zoom
  const latitude = Math.atan(Math.sinh(Math.PI * (1 - 2 * pixel.y / size))) * 180 / Math.PI
  return { longitude: ((pixel.x / size * 360 % 360 + 360) % 360) - 180, latitude: Math.max(-85, Math.min(85, latitude)) }
}

export function drawRaster(container: HTMLElement, endpoint: string, point: Point, title: string,
                           ready: () => void, fail: () => void): () => void {
  const view = document.createElement('div')
  view.className = 'destination-raster'
  const layer = document.createElement('div')
  layer.className = 'destination-raster__layer'
  const pin = document.createElement('span')
  pin.className = 'destination-raster__pin'
  pin.setAttribute('role', 'img')
  pin.setAttribute('aria-label', title)
  layer.appendChild(pin)
  const controls = document.createElement('div')
  controls.className = 'destination-raster__zoom'
  function zoomButton(label: string, glyph: string, delta: number) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'destination-raster__zoom-button'
    button.setAttribute('aria-label', label)
    button.textContent = glyph
    button.onclick = () => setZoom(zoom + delta)
    controls.appendChild(button)
    return button
  }
  const zoomIn = zoomButton('放大地图', '+', 1)
  const zoomOut = zoomButton('缩小地图', '−', -1)
  view.append(layer, controls)
  container.appendChild(view)

  let center = point, zoom = 16, ratio = 1, lastUrl = '', closed = false
  let displayed: HTMLImageElement | undefined
  let pending: HTMLImageElement | undefined
  let timeout: ReturnType<typeof setTimeout> | undefined
  function refresh() {
    if (closed || !view.clientWidth || !view.clientHeight) return
    ratio = Math.min(1, 1024 / Math.max(view.clientWidth, view.clientHeight))
    const width = Math.max(64, Math.round(view.clientWidth * ratio))
    const height = Math.max(64, Math.round(view.clientHeight * ratio))
    const url = new URL(endpoint, document.baseURI)
    for (const [key, value] of Object.entries({ longitude: center.longitude.toFixed(6), latitude: center.latitude.toFixed(6), zoom, width, height })) {
      url.searchParams.set(key, String(value))
    }
    if (url.href === lastUrl) return
    lastUrl = url.href
    const image = new Image()
    pending = image
    image.className = 'destination-raster__image'
    image.alt = '高德地图底图'
    image.draggable = false
    image.referrerPolicy = 'no-referrer'
    const target = project(point, zoom), middle = project(center, zoom)
    const offsetX = (target.x - middle.x) * view.clientWidth / width
    const offsetY = (target.y - middle.y) * view.clientHeight / height
    clearTimeout(timeout)
    const onFailure = () => { if (!closed && pending === image) fail() }
    timeout = setTimeout(onFailure, 16000)
    image.onerror = onFailure
    image.onload = () => {
      if (closed || pending !== image) return
      clearTimeout(timeout)
      displayed?.remove()
      layer.insertBefore(image, pin)
      displayed = image
      layer.style.transform = ''
      pin.style.left = 'calc(50% + ' + offsetX + 'px)'
      pin.style.top = 'calc(50% + ' + offsetY + 'px)'
      pin.style.visibility = 'visible'
      ready()
    }
    image.src = url.href
  }
  function setZoom(level: number) {
    zoom = Math.max(3, Math.min(17, level))
    zoomIn.disabled = zoom === 17
    zoomOut.disabled = zoom === 3
    refresh()
  }
  let drag: { id: number; x: number; y: number } | null = null
  layer.onpointerdown = event => {
    if (drag || !event.isPrimary || event.button !== 0) return
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY }
    layer.setPointerCapture(event.pointerId)
  }
  layer.onpointermove = event => {
    if (!drag || event.pointerId !== drag.id) return
    layer.style.transform = 'translate(' + (event.clientX - drag.x) + 'px,' + (event.clientY - drag.y) + 'px)'
  }
  layer.onpointerup = event => {
    if (!drag || event.pointerId !== drag.id) return
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y
    drag = null
    layer.style.transform = ''
    if (Math.abs(dx) + Math.abs(dy) < 5) return
    const middle = project(center, zoom)
    center = unproject({ x: middle.x - dx * ratio, y: middle.y - dy * ratio }, zoom)
    refresh()
  }
  layer.onpointercancel = () => { drag = null; layer.style.transform = '' }
  layer.ondblclick = () => setZoom(zoom + 1)
  let pinch: { distance: number; scale: number } | null = null
  const distance = (touches: TouchList) => Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY)
  layer.ontouchstart = event => {
    if (event.touches.length !== 2) return
    drag = null
    pinch = { distance: Math.max(1, distance(event.touches)), scale: 1 }
  }
  layer.ontouchmove = event => {
    if (!pinch || event.touches.length !== 2) return
    pinch.scale = Math.max(.5, Math.min(2, distance(event.touches) / pinch.distance))
    layer.style.transform = 'scale(' + pinch.scale + ')'
  }
  layer.ontouchend = () => {
    if (!pinch) return
    layer.style.transform = ''
    const change = Math.round(Math.log2(pinch.scale))
    pinch = null
    if (change) setZoom(zoom + change)
  }
  layer.ontouchcancel = () => { pinch = null; layer.style.transform = '' }
  const sizeObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(refresh) : null
  sizeObserver?.observe(view)
  window.addEventListener('resize', refresh)
  refresh()
  return () => {
    closed = true
    clearTimeout(timeout)
    if (pending) { pending.onload = null; pending.onerror = null }
    sizeObserver?.disconnect()
    window.removeEventListener('resize', refresh)
    view.remove()
  }
}
