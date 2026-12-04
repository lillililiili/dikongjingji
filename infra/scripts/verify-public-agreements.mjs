import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'

const inspectionDocs = ['USER_AGREEMENT', 'PRIVACY_POLICY', 'CHILD_PRIVACY_RULES']
const allPublicDocs = [...inspectionDocs, 'TRADE_AGREEMENT', 'ENROLLMENT_NOTICE']
const usage = [
  'node infra/scripts/verify-public-agreements.mjs --api <公开 API 来源> [--scope inspection|all] [--approved <批准清单.json>]',
  'node infra/scripts/verify-public-agreements.mjs --digest <协议类型> <本地正文.json>',
].join('\n')

const readJson = async path => JSON.parse((await readFile(path, 'utf8')).replace(/^\uFEFF/, ''))
const hasText = value => typeof value === 'string' && /[^\p{White_Space}\p{Cf}\p{Cc}]/u.test(value)

// 与 openapi-platform-resources.yaml 的 PublishedAgreement 保持相同的字段及章节顺序。
function documentDigest(doc, document) {
  if (!hasText(document?.title) || !hasText(document.version)) throw new Error('标题或版本为空')
  const { title, version, publishedOn, sections } = document
  const date = typeof publishedOn === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(publishedOn)
    ? new Date(publishedOn + 'T00:00:00Z') : null
  if (!date || !Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== publishedOn) {
    throw new Error('生效日期格式无效')
  }
  if (!Array.isArray(sections) || !sections.length ||
      !sections.every(section => hasText(section?.title) && hasText(section?.body))) {
    throw new Error('缺少有效章节标题或正文')
  }
  const canonical = { doc, title, version, publishedOn, sections: sections.map(s => ({ title: s.title, body: s.body })) }
  return createHash('sha256').update(JSON.stringify(canonical), 'utf8').digest('hex')
}

function apiOrigin(value) {
  let url
  try { url = new URL(value) } catch { /* below */ }
  if (!url || url.username || url.password || url.pathname !== '/' || url.search || url.hash ||
      !(url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))) {
    throw new Error('请提供 HTTPS API 来源；本机回环可用 HTTP。地址中不能包含凭据、路径或查询参数。')
  }
  return url.origin
}

async function checkDocument(origin, doc, approved, today) {
  let response
  try {
    response = await fetch(origin + '/api/v1/platform/agreements/' + doc, {
      headers: { Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(10_000),
    })
  } catch { throw new Error('请求失败、超时或被重定向') }
  if (response.status !== 200) throw new Error('公开接口 HTTP ' + response.status)
  let document
  try { document = await response.json() } catch { throw new Error('公开接口没有返回有效 JSON') }
  const hash = documentDigest(doc, document)
  if (document.publishedOn > today) throw new Error('协议尚未生效')
  console.log(doc, 'version=' + JSON.stringify(document.version), 'publishedOn=' + document.publishedOn, 'sha256=' + hash)
  if (!hasText(approved?.version) || typeof approved.sha256 !== 'string' || !/^[a-f\d]{64}$/i.test(approved.sha256)) {
    throw new Error('缺少有效的批准版本或 SHA-256')
  }
  if (document.version !== approved.version) throw new Error('与批准版本不符')
  if (hash !== approved.sha256.toLowerCase()) throw new Error('与批准摘要不符')
}

async function main() {
  let args
  try {
    args = parseArgs({ allowPositionals: true, options: {
      api: { type: 'string' }, approved: { type: 'string' }, digest: { type: 'string' }, scope: { type: 'string' }, help: { type: 'boolean' },
    } })
  } catch { throw new Error(usage) }
  const { values, positionals } = args
  if (values.help) { console.log(usage); return }
  if (values.digest !== undefined) {
    if (!allPublicDocs.includes(values.digest) || positionals.length !== 1 || values.api || values.approved || values.scope !== undefined) throw new Error(usage)
    let data
    try { data = await readJson(positionals[0]) } catch { throw new Error('本地正文文件无法读取或 JSON 格式无效') }
    console.log(documentDigest(values.digest, data))
    return
  }
  const scope = values.scope ?? 'inspection'
  if (!values.api || positionals.length || !['inspection', 'all'].includes(scope)) throw new Error(usage)
  const requiredDocs = scope === 'all' ? allPublicDocs : inspectionDocs
  const origin = apiOrigin(values.api)
  let approvals
  if (values.approved) {
    try { approvals = await readJson(values.approved) } catch { throw new Error('批准清单无法读取或 JSON 格式无效') }
  } else {
    console.error('缺少业务批准清单，本次只诊断可读性，核验结果为未通过。')
  }
  const today = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date())
  for (const doc of requiredDocs) {
    try {
      await checkDocument(origin, doc, approvals?.[doc], today)
    } catch (error) {
      process.exitCode = 1
      console.error(doc, error.message)
    }
  }
  if (!process.exitCode) console.log(scope === 'all' ? '五份公开协议与批准清单一致。' : '三份首发协议与批准清单一致。')
}

main().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
