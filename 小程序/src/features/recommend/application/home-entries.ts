import { lineIconPath } from '@/shared/ui/line-icons'
import type { MallCategory } from '@/features/mall/domain/mall'

// Two-colour paths from the supplied SkyHero shortcuts. Each glyph is encoded once.
function glyph(main: string, accent: string, solid = false): string {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round">'
    + '<path d="' + main + '" stroke="#1c293c" stroke-width="1.7"/>'
    + '<path d="' + accent + '" stroke="#ff6808" stroke-width="' + (solid ? 1 : 2.05)
    + '" fill="' + (solid ? '#ff6808' : 'none') + '"/></svg>'
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
}

export const shortcutIcons = {
  drone: glyph('M7.5 7.5l9 9m0-9l-9 9M8.2 5.5a2.7 2.7 0 1 1-5.4 0 2.7 2.7 0 1 1 5.4 0M21.2 5.5a2.7 2.7 0 1 1-5.4 0 2.7 2.7 0 1 1 5.4 0M8.2 18.5a2.7 2.7 0 1 1-5.4 0 2.7 2.7 0 1 1 5.4 0M21.2 18.5a2.7 2.7 0 1 1-5.4 0 2.7 2.7 0 1 1 5.4 0', 'M10.5 9.5h3a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-3a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1z', true),
  rental: glyph('M5.5 4.7h13a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-12a2 2 0 0 1 2-2zM3.5 9.2h17M8 2.6v4M16 2.6v4', 'M8.5 14.7l2.4 2.3 4.6-4.5'),
  edit: glyph('M11.5 4H6a2.5 2.5 0 0 0-2.5 2.5v11.3A2.5 2.5 0 0 0 6 20.3h11.3a2.5 2.5 0 0 0 2.5-2.5v-5.5M7.8 16h5.8', 'M9 12.5l.7-3 7-7a1.6 1.6 0 0 1 2.3 0l.5.5a1.6 1.6 0 0 1 0 2.3l-7 7-3.5.7z', true),
  shield: glyph('M12 2.2c2.8 1.8 5.1 2.6 8 3.1v5.4c0 5.1-3.3 8.6-8 11-4.7-2.4-8-5.9-8-11V5.3c2.9-.5 5.2-1.3 8-3.1z', 'M8.6 11.6l2.4 2.5 4.6-5'),
  robot: glyph('M7 7h10a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3v-7a3 3 0 0 1 3-3zM12 7V3.5M10.5 3h3M1.8 12v3M22.2 12v3M10 16.5h4', 'M9 11.5V13M15 11.5V13'),
  course: glyph('M2 9l10-5 10 5-10 5zM5.8 11v5.5c2 3.8 10.4 3.8 12.4 0V11', 'M21.5 9.4v6.2'),
  screenPlay: glyph('M6 4.5h12A3.5 3.5 0 0 1 21.5 8v8a3.5 3.5 0 0 1-3.5 3.5H6A3.5 3.5 0 0 1 2.5 16V8A3.5 3.5 0 0 1 6 4.5z', 'M10 8.7l5.3 3.3-5.3 3.3z', true),
  box: glyph(lineIconPath('box'), 'M7.6 5.1l8.8 4v3.3'),
}

type Entry<T> = { code: T; label: string; icon: keyof typeof shortcutIcons }
export type HomeShortcut = Entry<MallCategory | 'DEMAND' | 'INSURANCE' | 'VIDEO'>

const categories: Entry<MallCategory>[] = [
  { code: 'ROBOT', label: '机器人', icon: 'robot' },
  { code: 'DRONE', label: '无人机', icon: 'drone' },
  { code: 'PARTS', label: '配件耗材', icon: 'box' },
  { code: 'RENTAL', label: '设备租赁', icon: 'rental' },
  { code: 'COURSE', label: '在线课程', icon: 'course' },
]

export function mallEntries(course: boolean, rental: boolean) {
  return categories.filter(item => (course || item.code !== 'COURSE') && (rental || item.code !== 'RENTAL'))
}

export function homeShortcuts(flags: {
  mall: boolean; course: boolean; rental: boolean; demand: boolean; content: boolean; preview: boolean; local: boolean
}): HomeShortcut[] {
  const entries: HomeShortcut[] = []
  if (flags.mall) {
    entries.push({ code: 'ROBOT', label: '选机器人', icon: 'robot' })
    if (flags.local && flags.rental) entries.push({ code: 'RENTAL', label: '租设备', icon: 'rental' })
  }
  if (flags.local && flags.demand) entries.push({ code: 'DEMAND', label: '发布需求', icon: 'edit' })
  if (flags.preview && flags.local) entries.push({ code: 'INSURANCE', label: '保险服务', icon: 'shield' })
  if (flags.mall) entries.push(...mallEntries(flags.course, false).filter(item => item.code !== 'ROBOT'))
  if (flags.content) entries.push({ code: 'VIDEO', label: '看视频', icon: 'screenPlay' })
  return entries
}
