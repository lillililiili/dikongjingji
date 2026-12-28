import { onBeforeUnmount, ref } from 'vue'

export function useMessageScroll() {
  const scrolling = ref(false)
  let timer: ReturnType<typeof setTimeout> | undefined
  function noteScroll() {
    scrolling.value = true
    clearTimeout(timer)
    timer = setTimeout(() => { scrolling.value = false }, 280)
  }
  onBeforeUnmount(() => clearTimeout(timer))
  return { scrolling, noteScroll }
}

export interface Point { x: number; y: number }

export interface Obstacle { left: number; right: number; top: number; bottom: number }

// The centre must leave room for the 44px button and its badge on the chosen edge.
export function messagePosition(point: Point, width: number, height: number, top: number,
  backTop: boolean, checkout: boolean, snap: boolean, obstacles: Obstacle[] = []): Point {
  const x = snap ? (point.x < width / 2 ? 38 : width - 38) : Math.min(width - 38, Math.max(38, point.x))
  const bottom = checkout || (backTop && x > width - 94) ? 96 : 40
  const min = top + 30
  const max = height - bottom - 22
  const y = Math.max(min, Math.min(max, point.y))
  if (!snap) return { x, y }
  const near = obstacles.filter(rect => rect.left < x + 28 && rect.right > x - 28)
  const free = (cy: number) => near.every(rect => cy + 26 <= rect.top || cy - 26 >= rect.bottom)
  if (free(y)) return { x, y }
  const candidates = near.flatMap(rect => [rect.top - 26, rect.bottom + 26])
    .filter(cy => cy >= min && cy <= max && free(cy))
    .sort((a, b) => Math.abs(a - y) - Math.abs(b - y))
  return { x, y: candidates[0] ?? y }
}
