import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as wait } from 'node:timers/promises'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '../../..')
const runtime = join(root, '.runtime', 'e2e')
const files = join(runtime, 'files')
const credentials = join(runtime, 'credentials.json')
const mobile = join(root, 'apps', 'mobile')
const api = 'http://127.0.0.1:18428'
const admin = 'http://127.0.0.1:17438'
const h5 = 'http://127.0.0.1:5185'
const pilotPort = process.env.E2E_PILOT_PORT
if (pilotPort && (!/^\d+$/.test(pilotPort) || Number(pilotPort) < 1024 || Number(pilotPort) > 65535
    || [17430,18420,5182,17460,18428,17438,5185,17468].includes(Number(pilotPort)))) {
  throw new Error('E2E_PILOT_PORT 须为独立飞手测试端口，例如 5198')
}
const pilotOrigin = pilotPort ? 'http://127.0.0.1:' + Number(pilotPort) : undefined
const fake = 'http://127.0.0.1:17468'
const database = process.env.E2E_PG_DATABASE || 'inspection_e2e'
if (!/^inspection_e2e(?:_[a-z0-9_]+)?$/.test(database)) {
  throw new Error('隔离测试库名须为 inspection_e2e 或以 inspection_e2e_ 开头')
}
const compose = ['compose', '-p', 'inspection-e2e', '-f', join(here, 'compose.yaml')]
const children = new Set()
const [mode, ...args] = process.argv.slice(2)
if (!['up','test','stop'].includes(mode)) {
  throw new Error('运行 stack.mjs up、stack.mjs test [Playwright 参数] 或 stack.mjs stop')
}
mkdirSync(files, {recursive: true})
if (!existsSync(credentials)) {
  const token = () => randomBytes(32).toString('base64')
  writeFileSync(credentials, JSON.stringify({
    E2E_DATABASE_PASSWORD: token(), E2E_MINIO_PASSWORD: token(), DEV_OPERATOR_PASSWORD: token(),
    INSPECTION_JWT_HMAC_BASE64_SECRET: token(), INSPECTION_DATA_ENCRYPTION_BASE64_KEY: token(),
  }), {flag:'wx', mode:0o600})
}
const keys = JSON.parse(readFileSync(credentials, 'utf8'))
// A developer terminal may already contain production or daily-stack connection settings.
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  !/^(?:SPRING_|SERVER_|INSPECTION_|IDENTITY_|TRADE_|OPS_|MALL_|EXPERIENCE_|PLATFORM_|LIVE_|SERVICE_ORDER_|DEV_MEDIA_|JAVA_TOOL_OPTIONS$|JDK_JAVA_OPTIONS$)/i.test(key)))
Object.assign(env, keys)
function run(command, argv, cwd=root, overrides={}) {
  const result = spawnSync(command, argv, {cwd,env:{...env,...overrides},stdio:'inherit',windowsHide:true})
  if (result.error) throw result.error
  return result.status ?? 1
}
function launch(command, argv, cwd, overrides) {
  const child = spawn(command, argv, {cwd,env:{...env,...overrides},stdio:'inherit',windowsHide:true})
  children.add(child)
  child.once('error', error => { console.error(error.message); halt(1) })
  child.once('exit', code => { children.delete(child); if (children.size) halt(code || 1) })
  return child
}
let stopping = false
function halt(code) {
  if (stopping) return
  stopping = true
  for (const child of children) child.kill()
  process.exit(code)
}
async function checkPort(port) {
  const probe = createServer()
  await new Promise((ok, fail) => probe.once('error',fail).listen(port,'127.0.0.1',ok))
  await new Promise(ok => probe.close(ok))
}
async function ready(url) {
  for (let n=0;n<120;n++) {
    try { if ((await fetch(url,{signal:AbortSignal.timeout(2000)})).ok) return } catch {}
    await wait(1000)
  }
  throw new Error('测试服务启动超时 '+url)
}

// Only this isolated test stack publishes fixture text. Existing published versions are preserved.
async function seedAgreementFixtures() {
  const login = await fetch(api + '/api/v1/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ loginName: 'dev-operator', password: keys.DEV_OPERATOR_PASSWORD }),
  })
  if (!login.ok) throw new Error('无法登录独立测试工作台')
  const headers = { Authorization: 'Bearer ' + (await login.json()).accessToken, 'Content-Type': 'application/json' }
  for (const doc of ['USER_AGREEMENT', 'PRIVACY_POLICY']) {
    const current = await fetch(api + '/api/v1/platform/agreements/' + doc)
    if (current.ok) continue
    if (current.status !== 404) throw new Error('无法核对独立库的协议版本')
    const draft = await fetch(api + '/api/v1/ops/agreements', { method: 'POST', headers,
      body: JSON.stringify({ doc, version: 'QA-E2E-1', title: '独立测试协议 ' + doc, effectiveOn: '2010-01-01',
        sections: doc === 'USER_AGREEMENT'
          ? [{ title: '测试范围', body: '仅用于独立测试库中的账号确认与巡检预约。' },
             { title: '商城交易规则', body: '下单前请核对商品、销售方、价格和配送方式。' }]
          : [{ title: '测试范围', body: '仅用于独立测试库中的隐私政策确认。' }] }),
    })
    if (!draft.ok) throw new Error('无法建立独立库协议草稿 ' + draft.status)
    const { document } = await draft.json()
    const saved = await fetch(api + '/api/v1/ops/agreements/' + document.id + '/publish', {
      method: 'POST', headers, body: JSON.stringify({ revision: document.revision }),
    })
    if (!saved.ok) throw new Error('无法发布独立库协议 ' + saved.status)
  }
}

function bucketRequest(method, bucket) {
  const command = process.platform === 'win32' ? 'curl.exe' : 'curl'
  const result = spawnSync(command, ['--config','-', '--silent','--show-error','--output',
    process.platform === 'win32' ? 'NUL' : '/dev/null','--write-out','%{http_code}',
    ...(method === 'HEAD' ? ['--head'] : ['--request','PUT']),
    'http://127.0.0.1:19018/'+bucket], {
    input:'aws-sigv4 = "aws:amz:us-east-1:s3"\nuser = "inspection-e2e:'+keys.E2E_MINIO_PASSWORD+'"\n',
    encoding:'utf8', windowsHide:true,
  })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error('初始化测试存储失败 '+result.stderr)
  return Number(result.stdout)
}

if (mode==='stop') {
  process.exit(run('docker',[...compose,'stop']))
}
if (mode==='test') {
  const playwright=join(mobile,'node_modules','@playwright','test','cli.js')
  process.exit(run(process.execPath,[playwright,'test',...args],mobile,{
    E2E_API_URL:api,PLAYWRIGHT_API_BASE_URL:api,PLAYWRIGHT_BASE_URL:h5,ADMIN_BASE_URL:admin,
    E2E_FAKE_WECHAT_URL:fake,E2E_PG_CONTAINER:'inspection-e2e-postgres-1',E2E_PG_DATABASE:database,
    E2E_FILES_ROOT:files,
    ...(pilotOrigin ? { E2E_PILOT_URL:pilotOrigin } : {}),
  }))
}
const jar = resolve(process.env.E2E_BACKEND_JAR || join(root,'backend/bootstrap/target/bootstrap-0.1.0-SNAPSHOT.jar'))
if (!existsSync(jar)) throw new Error('请先使用 JDK 21 执行 mvnw -pl :bootstrap -am package 或指定 E2E_BACKEND_JAR')
for (const port of [18428,17438,17468]) await checkPort(port)
if (pilotPort) await checkPort(Number(pilotPort))
if (run('docker',[...compose,'up','-d','--wait','postgres','redis','minio'])) process.exit(1)
process.once('SIGINT',()=>halt(0))
process.once('SIGTERM',()=>halt(0))
try {
  await ready('http://127.0.0.1:19018/minio/health/live')
  for (const bucket of ['dev-inspection-quarantine','dev-inspection-private']) {
    const status = bucketRequest('HEAD',bucket)
    if (status !== 200 && !(status === 404 && bucketRequest('PUT',bucket) === 200)) {
      throw new Error('请检查测试存储配置，无法初始化 '+bucket)
    }
  }
  const fakeDir=join(runtime,'fake-wechat')
  launch(process.execPath,[join(root,'infra/dev/fake-wechat/server.mjs')],root,{
    FAKE_WECHAT_PORT:'17468',FAKE_WECHAT_DIR:fakeDir,FAKE_WECHAT_BACKEND_URL:api,
  })
  await ready(fake+'/_control/orders')
  const pay=Object.fromEntries(readFileSync(join(fakeDir,'backend.env'),'utf8').trim().split(/\r?\n/).map(line=>{
    const pos=line.indexOf('=')
    return [line.slice(0,pos),line.slice(pos+1)]
  }))
  launch(process.env.E2E_JAVA || 'java',['-Xms64m','-Xmx512m','-Djava.io.tmpdir='+files,'-jar',jar],root,{
    ...pay, SERVER_PORT:'18428',SERVER_ADDRESS:'127.0.0.1',SPRING_PROFILES_ACTIVE:'dev',INSPECTION_ENVIRONMENT:'dev',
    INSPECTION_DB_URL:'jdbc:postgresql://127.0.0.1:15438/'+database,INSPECTION_DB_USERNAME:'inspection_e2e',
    INSPECTION_DB_PASSWORD:keys.E2E_DATABASE_PASSWORD,INSPECTION_REDIS_HOST:'127.0.0.1',INSPECTION_REDIS_PORT:'16388',
    INSPECTION_REDIS_PASSWORD:'',INSPECTION_REDIS_APPLICATION_NAMESPACE:'e2e',
    INSPECTION_MINIO_ENABLED:'true',INSPECTION_MINIO_ENDPOINT:'http://127.0.0.1:19018',
    INSPECTION_MINIO_PUBLIC_ENDPOINT:'http://127.0.0.1:19018',INSPECTION_MINIO_ACCESS_KEY:'inspection-e2e',
    INSPECTION_MINIO_SECRET_KEY:keys.E2E_MINIO_PASSWORD,INSPECTION_RESERVATION_ALLOWED_MIME_TYPES:'application/pdf,image/jpeg,image/png',
    INSPECTION_CORS_ALLOWED_ORIGINS:[h5,admin,pilotOrigin].filter(Boolean).join(','), PLATFORM_DEMO_DATA_ENABLED:'true',PLATFORM_DEMO_DATA_REFRESH_AT_MIDNIGHT:'false',
    PLATFORM_WEATHER_ENABLED:'false',PLATFORM_BOOTSTRAP_OPERATOR_LOGIN:'',PLATFORM_BOOTSTRAP_OPERATOR_PASSWORD:'',
    INSPECTION_PAYMENT_NODES_ENABLED:'true', DEV_MEDIA_ROOT:join(mobile,'src/static'),MALL_MEDIA_PUBLIC_BASE_URL:api+'/api/v1/mall/media',
    MALL_MEDIA_DIR:join(files,'lowaltitude-dev-mall-media'),OPS_MEDIA_DIR:join(files,'lowaltitude-dev-ops-media'),
    OPS_MEDIA_PUBLIC_BASE_URL:'https://media.dev.localhost',
  })
  await ready(api+'/actuator/health')
  await seedAgreementFixtures()
  const adminDir = join(root,'apps/admin')
  launch(process.execPath,[join(adminDir,'node_modules/vite/bin/vite.js'),'--host','127.0.0.1','--port','17438','--strictPort'],
    adminDir,{ADMIN_API_TARGET:api})
  await ready(admin)
  if (pilotOrigin) {
    const uni = join(mobile,'node_modules/@dcloudio/vite-plugin-uni/bin/uni.js')
    launch(process.execPath,[uni,'-p','h5','--host','127.0.0.1','--port',pilotPort,'--strictPort'],mobile,{
      PILOT_CLIENT:'true', UNI_INPUT_DIR:join(mobile,'pilot'), UNI_OUTPUT_DIR:join(runtime,'pilot-h5'),
      VITE_INSPECTION_API_BASE_URL:api,VITE_INSPECTION_ALLOW_INSECURE_LOCAL_API:'true',
    })
    await ready(pilotOrigin)
  }
  console.log('独立测试栈已就绪。另开终端运行 node infra/dev/e2e/stack.mjs test <测试文件>。')
} catch (error) {
  console.error(error.message)
  halt(1)
}
