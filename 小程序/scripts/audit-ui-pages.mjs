import { readFileSync, existsSync, writeFileSync, mkdirSync } from 'node:fs'
import { posix } from 'node:path'
import { gunzipSync } from 'node:zlib'
import ts from 'typescript'

const read = file => readFileSync(file, 'utf8')
const src = '../临时文件夹/小程序端修改/'
const html = read(src + '新版本UI.html')
const { js } = JSON.parse(gunzipSync(Buffer.from(html.match(/<script id="bundle"[^>]*>([^<]+)<\/script>/)[1], 'base64'))).app.client
const pages = JSON.parse(read('src/pages.json'))
const local = new Set([...pages.pages.map(p => p.path), ...pages.subPackages.flatMap(s => s.pages.map(p => s.root + '/' + p.path))])
// Read the bundle as syntax, never execute the prototype or use its account data.
const tree = ts.createSourceFile('prototype.js', js, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)
const components = new Map()
function visit(node) {
  if (ts.isPropertyAssignment(node) && node.name.getText(tree) === '__name') {
    let owner = node.parent
    while (owner && !ts.isBinaryExpression(owner) && !ts.isVariableDeclaration(owner)) owner = owner.parent
    if (owner) {
      const key = (owner.left || owner.name).getText(tree)
      const body = node.parent.getText(tree)
      components.set(key, { name: node.initializer.text, body })
    }
  }
  ts.forEachChild(node, visit)
}
visit(tree)
const exportsMap = new Map([...js.matchAll(/([\w$]+)=\{\};\w+\(\1,\{default:\(\)=>([\w$]+)/g)].map(m => [m[1], m[2]]))
const loaders = new Map([...js.matchAll(/([\w$]+)=\(\)=>\w+\(\(\)=>Promise.resolve\(\).then\(\(\)=>\([\w$]+\(\),([\w$]+)\)\)/g)].map(m => [m[1], exportsMap.get(m[2])]))
const reg = js.slice(js.indexOf('window.__uniRoutes=[')).split('].map(')[0]
const paths = [...reg.matchAll(/(?:path|alias):"\/(pages\/[^"]+)"[^]{0,340}?loader:([\w$]+)/g)]
const textOf = str => [...new Set(str.match(/[\u4e00-\u9fff]{3,20}/g) ?? [])]
const loadVue = (file, files) => {
  if (files.has(file) || !existsSync(file)) return
  const body = read(file)
  files.set(file,body)
  for (const [,dep] of body.matchAll(/(?:from\s*|import\(\s*)['"]([^'"]+\.vue)['"]/g)) {
    const child = dep.startsWith('@/') ? 'src/' + dep.slice(2) : posix.join(posix.dirname(file),dep)
    loadVue(child, files)
  }
}
function prototype(key, seen) {
  if (!key || seen.has(key) || !components.has(key)) return
  const comp = components.get(key)
  seen.set(key,comp)
  for (const [,symbol] of comp.body.matchAll(/(?:\b(?:l|_|vt|M|ce)\(|:|=)([\w$]{2,})(?=[,)}])/g)) {
    if (symbol !== key) prototype(symbol, seen)
  }
}
const result = []
for (const [,route,loader] of paths) {
  const path = local.has(route) ? route : route.replace('pages/','subpkg/')
  const files = new Map(), target = new Map()
  loadVue('src/' + path + '.vue',files)
  const key = loaders.get(loader)
  prototype(key,target)
  const source = [...files.values()].join('\n')
  const missing = []
  for (const comp of target.values()) {
    const tokens = textOf(comp.body).filter(t => !source.includes(t))
    const hooks = [...comp.body.matchAll(/"data-testid":"([\w-]+)"/g)].map(m=>m[1]).filter(t => !source.includes(t))
    const classes = [...new Set([...comp.body.matchAll(/\bclass:"([\w -]+)"/g)].flatMap(m=>m[1].split(' ')).filter(c => c.length > 5 && !source.includes(c)))]
    if (tokens.length || hooks.length || classes.length) missing.push({ component: comp.name, tokens, hooks, classes })
  }
  result.push({ route, path, loader, key, registered: local.has(path) && files.size > 0, vue: [...files.keys()],
    prototype: [...target.values()].map(c=>c.name), missing })
}
mkdirSync('.runtime/p10', {recursive:true})
writeFileSync('.runtime/p10/inspection.json', JSON.stringify(result,null,2))
console.log({ components: components.size, exports: exportsMap.size, loaders: loaders.size, routes: result.length,
  registered: result.filter(row=>row.registered).length, matched: result.filter(row=>row.prototype.length).length })
const unresolved = result.filter(row => !row.registered || !row.prototype.length)
if (!result.length || unresolved.length || new Set(result.map(row => row.route)).size !== result.length) {
  console.error('Unresolved or duplicate prototype routes', unresolved.map(row => row.route))
  process.exitCode = 1
}
