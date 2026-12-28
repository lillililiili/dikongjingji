import { describe, expect, it } from 'vitest'
import { messagePosition } from './message-position'

describe('消息浮标', () => {
  it.each([320, 375, 430])('贴边且不覆盖返回顶部、胶囊与结算栏，宽度 %i', width => {
    const place = (x: number, y: number, backTop = false, cart = false) =>
      messagePosition({ x, y }, width, 600, 60, backTop, cart, true)
    expect(place(-10, -5)).toEqual({ x: 38, y: 90 })
    expect(place(width, 700)).toEqual({ x: width - 38, y: 538 })
    expect(place(width - 10, 700, true).y + 22).toBeLessThan(600 - 84)
    expect(place(10, 700, true).y).toBe(538)
    expect(place(10, 700, false, true).y + 22).toBeLessThan(600 - 76)
    const compare = { left: width - 100, right: width, top: 450, bottom: 490 }
    const docked = messagePosition({ x: width, y: 455 }, width, 600, 60, false, false, true, [compare])
    expect(docked.y + 22).toBeLessThan(compare.top)
    expect(messagePosition({ x: 132, y: 172 }, width, 600, 60, false, false, false))
      .toEqual({ x: 132, y: 172 })
  })
})
