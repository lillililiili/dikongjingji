import { lineIconPath } from '@/shared/ui/line-icons'

// V2 首页与商城共用双色图标。
function symbol(outline: string, accent: string, solid = false) {
  const orange = '#ff6808'
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"
    fill="none" stroke-linecap="round" stroke-linejoin="round">
    <path d="${outline}" stroke="#1c293c" stroke-width="1.7"/>
    <path d="${accent}" stroke="${orange}" stroke-width="${solid ? 1 : 2.05}" fill="${solid ? orange : 'none'}"/>
  </svg>`
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
}

export const shortcutIcons = {
  drone: symbol(
    'M7.5 7.5l9 9m0-9l-9 9M8.2 5.5a2.7 2.7 0 1 1-5.4 0 2.7 2.7 0 1 1 5.4 0M21.2 5.5a2.7 2.7 0 1 1-5.4 0 2.7 2.7 0 1 1 5.4 0M8.2 18.5a2.7 2.7 0 1 1-5.4 0 2.7 2.7 0 1 1 5.4 0M21.2 18.5a2.7 2.7 0 1 1-5.4 0 2.7 2.7 0 1 1 5.4 0',
    'M10.5 9.5h3a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-3a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1z', true),
  calendar: symbol(
    'M5.5 4.7h13a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-12a2 2 0 0 1 2-2zM3.5 9.2h17M8 2.6v4M16 2.6v4',
    'M8.5 14.7l2.4 2.3 4.6-4.5'),
  edit: symbol(
    'M11.5 4H6a2.5 2.5 0 0 0-2.5 2.5v11.3A2.5 2.5 0 0 0 6 20.3h11.3a2.5 2.5 0 0 0 2.5-2.5v-5.5M7.8 16h5.8',
    'M9 12.5l.7-3 7-7a1.6 1.6 0 0 1 2.3 0l.5.5a1.6 1.6 0 0 1 0 2.3l-7 7-3.5.7z', true),
  shield: symbol(
    'M12 2.2c2.8 1.8 5.1 2.6 8 3.1v5.4c0 5.1-3.3 8.6-8 11-4.7-2.4-8-5.9-8-11V5.3c2.9-.5 5.2-1.3 8-3.1z',
    'M8.6 11.6l2.4 2.5 4.6-5'),
  robot: symbol(
    'M7 7h10a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3v-7a3 3 0 0 1 3-3zM12 7V3.5M10.5 3h3M1.8 12v3M22.2 12v3M10 16.5h4',
    'M9 11.5V13M15 11.5V13'),
  box: symbol(lineIconPath('box'), 'M7.6 5.1l8.8 4v3.3'),
  course: symbol(
    'M2 9l10-5 10 5-10 5zM5.8 11v5.5c2 3.8 10.4 3.8 12.4 0V11',
    'M21.5 9.4v6.2'),
  society: symbol(
    'M2.5 6a2 2 0 0 1 2-2h15a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-15a2 2 0 0 1-2-2zM14 10h4m-4 4h3',
    'M5.6 15.8c.2-3.4 6.1-3.4 6.3 0M10.7 9.8a1.94 1.94 0 1 1-3.88 0 1.94 1.94 0 1 1 3.88 0'),
  screenPlay: symbol(
    'M6 4.5h12A3.5 3.5 0 0 1 21.5 8v8a3.5 3.5 0 0 1-3.5 3.5H6A3.5 3.5 0 0 1 2.5 16V8A3.5 3.5 0 0 1 6 4.5z',
    'M10 8.7l5.3 3.3-5.3 3.3z', true),
}
