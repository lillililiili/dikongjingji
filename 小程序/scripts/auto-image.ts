import { parse } from '@vue/compiler-sfc'
import type { Plugin } from 'vite'

// Transform only the rendered source. Store data, form submissions, sharing and the original viewer
// keep their canonical URLs. The runtime helper checks the public bucket and filename again.
export function withAutomaticImages(source: string, filename: string): string {
  if (!source.includes('<image') || !source.includes('script setup')) return source
  const { descriptor } = parse(source, { filename })
  const setup = descriptor.scriptSetup
  const root = descriptor.template?.ast
  if (!setup || !root) return source

  const edits: Array<{ start: number; end: number; text: string }> = []
  const rootChildren = root.children
  type Child = (typeof rootChildren)[number]
  function visit(node: Child) {
    if (node.type !== 1) return
    node.children.forEach(visit)
    if (node.tag !== 'image' || node.props.some(p => p.type === 6 && p.name === 'data-original')) return
    const src = node.props.find(p => p.type === 7 && p.name === 'bind' && p.arg?.loc.source === 'src')
    if (!src || src.type !== 7 || !src.exp) return
    const value = src.exp.loc.source
    // Cards that already handle their own size and fallback must not request a second thumbnail.
    if (/^\s*(?:thumbnail|bannerThumbnail)\(/.test(value)) return
    const error = node.props.find(p => p.type === 7 && p.name === 'on' && p.arg?.loc.source === 'error')
    const retry = `mpAutoRetry(${value}, 960)`
    const quote = source[src.exp.loc.start.offset - 1]
    const webp = node.props.some(p => p.name === 'webp' || (p.type === 7 && p.arg?.loc.source === 'webp'))
    const extra = (webp ? '' : ' webp') + (error ? '' : ` @error=${quote}${retry}${quote}`)
    edits.push({ start: src.loc.start.offset, end: src.loc.end.offset,
      text: `:src=${quote}mpAutoImage(${value}, 960)${quote}${extra}` })
    if (error?.type === 7 && error.exp) {
      const handle = error.exp.loc.source
      const body = /^[\w$.]+$/.test(handle) ? `${handle}($event)` : handle
      edits.push({ start: error.exp.loc.start.offset, end: error.exp.loc.end.offset,
        text: `if (!${retry}) { ${body}; }` })
    }
  }
  rootChildren.forEach(visit)
  if (!edits.length) return source
  const position = setup.loc.start.offset
  edits.push({ start: position, end: position, text:
    "\nimport { useThumbnail as useAutoImages } from '@/shared/ui/use-thumbnail'\n" +
    "const { thumbnail: mpAutoImage, retryOriginal: mpAutoRetry } = useAutoImages()\n" })
  for (const edit of edits.sort((a, b) => b.start - a.start)) {
    source = source.slice(0, edit.start) + edit.text + source.slice(edit.end)
  }
  return source
}

export function autoImagePlugin(): Plugin {
  return {
    name: 'low-altitude:mp-public-images',
    enforce: 'pre',
    transform(code, id) {
      if (!id.endsWith('.vue') || !id.includes('/src/') || id.includes('/node_modules/')) return
      const result = withAutomaticImages(code, id)
      if (result !== code) return { code: result, map: null }
    },
  }
}
