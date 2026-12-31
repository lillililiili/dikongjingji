import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent } from 'vue'

import { recordingClient } from '@/core/http/recording-client'

import SelectionDesk from './SelectionDesk.vue'
import { createSelectionApi, type Desk, type Item, type MaterialInput, type SourceInput } from './selection-api'
import { coverAdvice, materialProblem, originalLink, selectionLinks, sourceProblem } from './selection-rules'

const { get, post, confirmAction } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), confirmAction: vi.fn() }))
vi.mock('@/core/http', () => ({ http: { get, post } }))
vi.mock('@/core/ui/feedback', () => ({ confirmAction, notifyRecorded: vi.fn(), showError: vi.fn() }))

const base = '/api/v1/ops/content/selection'
const domain = 'press.example.org'
const original = 'https://' + domain + '/article?id=news_1'
const source: SourceInput = {
  allowReprint: false, allowOriginalImage: false,
  domain, name: '供稿单位', licenseRef: '合同编号', expiresAt: '2090-01-01T10:00:00+08:00', rightsConfirmed: true,
}
const active = { ...source, active: true, id: 's1' }
const material: MaterialInput = {
  reprintAuthorized: false, originalAuthor: null, imageAuthorized: false, imageCredit: null,
  sourceId: active.id, url: original, title: '云台兼容性说明', category: 'TECHNOLOGY', topic: 'DRONE',
  publishedAt: new Date(Date.now() - 3600000).toISOString(), evidence: '授权原件正文'.repeat(30),
  coverUrl: 'https://media.example.org/ops-media/62c9ae57-bd17-4511-9451-544b7e69f4ba.jpg', rightsConfirmed: true,
}
const desk: Desk = {
  ready: true, autoPublish: false, webEnabled: false, coverReady: false, canManage: true, canSearch: true, counts: { LOW_ALTITUDE: 4, DRONE: 4, ROBOT: 2 },
  sources: [active], total: 1, page: 1, size: 20,
  items: [{
    ...material, id: 'first', status: 'FOUND', createdAt: '2026-11-02T10:10:00Z',
    publishingKind: null, coverKind: null, mode: 'LICENSED', generatedTitle: null, secondaryUrl: null,
    reason: null, articleId: null, summary: null,
  }],
}

const web: Item = {
  ...desk.items[0]!, mode: 'WEB', id: 'web', sourceId: null, status: 'BLOCKED', secondaryUrl: 'https://tech.example.org/r?id=article-2',
  generatedTitle: '两类云台的适配条件', reason: '试跑通过，未开启自动发布', summary: '不同型号适用的云台配置有差异。',
}

it('全网稿分别校验两个来源链接，不允许私网、账号、重定向参数或危险协议，授权稿只认已登记域名', () => {
  for (const invalid of [
    'javascript:alert(1)', 'file:///example', 'http://press.example.org', '//press.example.org',
    'https://x.lan', 'https://x.internal', 'https://x.local', 'https://x.localhost', 'https://127.0.0.1',
    'https://[::1]/path', 'https://p.example.org:443/news', 'https://name:p@example.org',
    'https://press.example.org/path?redirect=elsewhere', 'https://press.example.org/a%0d%0a',
    'https://press.example.org/a/%2e%2e/b', original + '&token=k', original + '#detail',
  ]) {
    expect(selectionLinks({ ...web, url: invalid })[0]?.href).toBe('')
    expect(selectionLinks({ ...web, secondaryUrl: invalid })[1]?.href).toBe('')
  }
  expect(selectionLinks({ ...desk.items[0]!, url: web.secondaryUrl! }, active)[0]?.href).toBe('')
  expect(selectionLinks(desk.items[0]!)[0]?.href).toBe('')
})

it('选稿接口传服务端分页、身份凭据对应的写入参数和精确原件', async () => {
  const { http, requests } = recordingClient()
  const api = createSelectionApi(http)
  await api.list('DRONE', 'FOUND', 2, 20)
  await api.register(source)
  await api.submit(material)
  await api.search()
  await api.revoke('s1')
  await api.withdraw('first')
  expect(requests.map(req => [req.method, req.url, req.body ? JSON.parse(String(req.body)) : null])).toEqual([
    ['GET', base + '?topic=DRONE&status=FOUND&page=2&size=20', null],
    ['POST', base + '/sources', source], ['POST', base + '/materials', material], ['POST', base + '/search', {}],
    ['POST', base + '/sources/s1/revoke', {}], ['POST', base + '/items/first/withdraw', {}],
  ])
})

it('精确匹配来源和原文链接，拒绝账户、子域、端口、私密参数及路径绕行', () => {
  for (const key of ['id', 'articleId', 'item', 'p']) {
    const url = 'https://' + domain + '/page?' + key + '=a_0-B'
    expect(originalLink(url, domain)).toBe(url)
  }
  for (const value of [
    'http://' + domain, 'https://user@' + domain, 'https://x.' + domain, 'https://' + domain + ':443',
    original + '#fragment', original + '&token=private', 'https://' + domain + '?access=secret',
    'https://' + domain + '/%2e%2e/secret', original + 'a'.repeat(80), 'https://' + domain + '/' + 'a'.repeat(400),
  ]) expect(originalLink(value, domain)).toBe('')
  for (const value of ['a.internal', 'a.local', 'localhost', '1.2.3.4', 'https://' + domain, domain + '/news']) {
    expect(sourceProblem({ ...source, domain: value })).not.toBe('')
  }
})

it('全文转载和授权摘要的标题、正文长度独立核验，原图必须提供图片及署名', () => {
  const full = { ...material, reprintAuthorized: true, originalAuthor: '署名', evidence: '文', coverUrl: null }
  expect(materialProblem(full, [active])).toBe('')
  expect(materialProblem({ ...full, title: '文'.repeat(61) }, [active])).toContain('60')
  expect(materialProblem({ ...material, title: '文'.repeat(120), coverUrl: null }, [active])).toBe('')
  expect(materialProblem({ ...full, evidence: ' ' }, [active])).toContain('6000')
  expect(materialProblem({ ...full, evidence: '文'.repeat(6001) }, [active])).toContain('6000')
  expect(materialProblem({ ...full, originalAuthor: '字'.repeat(61) }, [active])).toContain('原作者')
  expect(materialProblem({ ...full, imageAuthorized: true, imageCredit: '摄影' }, [active])).toContain('封面图')
  expect(materialProblem({ ...material, imageAuthorized: true, imageCredit: '人'.repeat(61) }, [active])).toContain('图片署名')
  expect(materialProblem({ ...material, imageAuthorized: true, imageCredit: '摄影' }, [active])).toBe('')
  expect(coverAdvice({ coverReady: true })).toContain('主题封面')
  expect(coverAdvice({ coverReady: false })).toContain('纯文字审核')
})

it('原件须在 30 天内、具备有效授权和足量正文，提交配图时仅允许平台素材', () => {
  expect(sourceProblem(source)).toBe('')
  expect(materialProblem(material, [active])).toBe('')
  expect(materialProblem(material, [{ ...active, active: false }])).toContain('有效')
  expect(materialProblem(material, [{ ...active, expiresAt: material.publishedAt }])).toContain('有效')
  const now = Date.parse('2026-12-30T08:00:00+08:00')
  const day = 86_400_000
  for (const age of [0, 7 * day, 8 * day, 30 * day]) {
    const publishedAt = new Date(now - age).toISOString()
    expect(materialProblem({ ...material, publishedAt }, [active], now)).toBe('')
  }
  for (const publishedAt of [new Date(now - 30 * day - 1).toISOString(), new Date(now + 1).toISOString(), '']) {
    expect(materialProblem({ ...material, publishedAt }, [active], now)).toContain('30 天')
  }
  expect(materialProblem({ ...material, evidence: '短摘要' }, [active])).toContain('150')
  expect(materialProblem({ ...material, coverUrl: original }, [active])).toContain('封面')
})

const date = defineComponent({
  emits: ['update:modelValue'],
  template: '<input class="time" @input="$emit(\'update:modelValue\', $event.target.value)">',
})
const media = defineComponent({
  emits: ['update:modelValue'],
  template: '<input class="cover" @input="$emit(\'update:modelValue\', $event.target.value)">',
})

describe('运营选稿台', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    confirmAction.mockResolvedValue(true)
  })
  afterEach(() => { document.body.innerHTML = '' })

  async function open(data = desk) {
    get.mockResolvedValue(data)
    const wrapper = mount(SelectionDesk, { global: { plugins: [ElementPlus], stubs: { ElDatePicker: date, MediaField: media } } })
    await flushPromises()
    const button = (label: string) => wrapper.findAll('button').find(row => row.text() === label)!
    return { wrapper, button }
  }

  it('开启全网检索后没有授权来源也能直接发起，不提示登记或补原件', async () => {
    const { wrapper, button } = await open({
      ...desk, webEnabled: true, coverReady: true, sources: [], items: [], total: 0,
    })
    expect(wrapper.text()).toContain('全网检索')
    expect(wrapper.text()).toContain('近 30 天，优先近 7 天')
    expect(wrapper.text()).toContain('近 7 天检索')
    expect(wrapper.text()).not.toMatch(/请先登记|来源授权无效|前往来源管理/)
    expect(button('登记供稿')).toBeUndefined()
    expect(button('联网检索').attributes('disabled')).toBeUndefined()
    await button('联网检索').trigger('click')
    await flushPromises()
    expect(confirmAction).toHaveBeenCalledWith(expect.objectContaining({
      title: expect.stringContaining('全网'), message: expect.stringContaining('本轮试跑'),
    }))
    expect(post).toHaveBeenCalledWith(base + '/search', {})
    wrapper.unmount()
  })

  it('同时检索全网和授权来源时，区分本地修正、千问单次终审和调用费用', async () => {
    const { wrapper, button } = await open({ ...desk, webEnabled: true, coverReady: true })
    confirmAction.mockResolvedValueOnce(false)
    await button('联网检索').trigger('click')
    await flushPromises()
    const message = confirmAction.mock.calls[0]?.[0]?.message
    expect(message).toContain('最多 20 次')
    expect(message).toContain('本地校验未通过的简讯可在终审前修正一次')
    expect(message).toContain('千问对终稿统一审核一次')
    expect(message).toContain('有图时同时审核配图')
    expect(message).toContain('未通过即停止')
    expect(message).toContain('按实际调用计费')
    expect(message).not.toMatch(/联网复核|重新核对|内容安全|阿里云/)
    expect(post).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('已发布的单源全网稿只展示实际出处', async () => {
    const { wrapper } = await open({
      ...desk, webEnabled: true, autoPublish: true, sources: [],
      items: [{ ...web, status: 'PUBLISHED', publishingKind: 'WEB', secondaryUrl: null, reason: null }],
    })
    const detail = wrapper.get('article')
    expect(detail.text()).toContain('App 发现 · 资讯')
    expect(detail.findAll('a').map(link => link.attributes('href'))).toEqual([web.url])
    expect(detail.text()).not.toMatch(/来源二|链接不可用|检索线索/)
    wrapper.unmount()
  })

  it('显示全网选题、生成标题、试跑摘要、两个原始来源和原因，全网稿不可补原件', async () => {
    const { wrapper, button } = await open({ ...desk, webEnabled: true, coverReady: true, items: [web] })
    const detail = wrapper.get('article')
    expect(detail.get('h2').text()).toBe(web.generatedTitle)
    expect(detail.text()).toContain(web.title)
    expect(detail.text()).toContain('全网编稿')
    expect(detail.text()).toContain(web.reason)
    expect(detail.text()).toContain(web.summary)
    const links = detail.findAll('a')
    expect(links.map(link => link.attributes('href'))).toEqual([web.url, web.secondaryUrl])
    for (const link of links) {
      expect(link.attributes('rel')).toBe('noopener noreferrer')
      expect(link.attributes('referrerpolicy')).toBe('no-referrer')
    }
    expect(button('补充授权原件')).toBeUndefined()
    expect(detail.text()).not.toContain('来源授权无效')
    wrapper.unmount()
  })

  it('无主题封面的全网稿可经纯文字审核发布，缺少出处的线索仍不能补授权材料', async () => {
    const { wrapper, button } = await open({
      ...desk, webEnabled: true, autoPublish: true, coverReady: false,
      items: [{ ...web, status: 'FOUND', reason: '仅保留线索', secondaryUrl: null, generatedTitle: null, summary: null }],
    })
    expect(wrapper.text()).toContain('纯文字')
    expect(wrapper.text()).toContain('审核通过后自动发布到 App')
    expect(wrapper.get('article').text()).toContain('检索线索')
    expect(wrapper.get('article').findAll('a')).toHaveLength(1)
    expect(button('补充授权原件')).toBeUndefined()
    expect(button('登记供稿')).toBeDefined()
    await button('联网检索').trigger('click')
    await flushPromises()
    const message = confirmAction.mock.calls[0]?.[0]?.message
    expect(message).toContain('纯文字审核')
    expect(message).toContain('千问对终稿统一审核一次')
    expect(message).toContain('审核通过后自动发布到 App')
    expect(post).toHaveBeenCalledWith(base + '/search', {})
    wrapper.unmount()
  })

  it('全网已发布稿可按稿撤回，服务端禁止检索时即使有封面也不能绕过', async () => {
    const { wrapper, button } = await open({
      ...desk, webEnabled: true, coverReady: true, canSearch: false, sources: [],
      items: [{ ...web, status: 'PUBLISHED', reason: null }],
    })
    expect(button('联网检索').attributes('disabled')).toBeDefined()
    await button('撤回稿件').trigger('click')
    await flushPromises()
    expect(confirmAction).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining(web.generatedTitle!) }))
    expect(post).toHaveBeenCalledWith(base + '/items/web/withdraw', {})
    wrapper.unmount()
  })

  it('未接入时可登记来源，未确认核权不能提交，按北京时间登记', async () => {
    const { wrapper, button } = await open({ ...desk, ready: false, canSearch: false, sources: [], items: [], total: 0 })
    expect(wrapper.text()).toContain('通义千问尚未接入')
    expect(wrapper.text()).not.toContain('阿里云')
    expect(wrapper.text()).not.toContain('无检索权限')
    expect(button('联网检索').attributes('disabled')).toBeDefined()
    await wrapper.get('#tab-sources').trigger('click')
    await button('登记来源').trigger('click')
    await flushPromises()
    const form = wrapper.get('.el-dialog')
    const submit = form.findAll('button').find(row => row.text() === '登记来源')!
    expect(submit.attributes('disabled')).toBeDefined()
    const inputs = form.findAll('.el-input__inner')
    await inputs[0]!.setValue(source.name)
    await inputs[1]!.setValue(domain)
    await inputs[2]!.setValue(source.licenseRef)
    await form.get('.time').setValue(source.expiresAt.slice(0, 19))
    await form.get('[data-testid="rights-confirmed"] input').setValue(true)
    await submit.trigger('click')
    await flushPromises()
    expect(post).toHaveBeenCalledWith(base + '/sources', source)
    wrapper.unmount()
  })

  it('检索和核权权限分开，拒绝确认时不写入', async () => {
    const { wrapper, button } = await open({ ...desk, canManage: false })
    expect(wrapper.text()).toContain('无来源管理')
    expect(button('登记供稿')).toBeUndefined()
    expect(button('补充授权原件')).toBeUndefined()
    confirmAction.mockResolvedValueOnce(false)
    await button('联网检索').trigger('click')
    await flushPromises()
    expect(post).not.toHaveBeenCalled()
    await button('联网检索').trigger('click')
    await flushPromises()
    expect(post).toHaveBeenCalledWith(base + '/search', {})
    wrapper.unmount()
  })

  it('从线索提交原件，保留精确 URL 和来源，不把摘要当作原文', async () => {
    const { wrapper, button } = await open()
    await button('补充授权原件').trigger('click')
    await flushPromises()
    const form = wrapper.get('.el-dialog')
    expect(form.find('input[readonly]').exists()).toBe(true)
    const publishedAt = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 19)
    await form.get('.time').setValue(publishedAt)
    await form.get('.cover').setValue(material.coverUrl)
    await form.get('[data-testid="rights-confirmed"] input').setValue(true)
    const submit = form.findAll('button').find(row => row.text() === '补充授权原件')!
    await submit.trigger('click')
    await flushPromises()
    expect(form.text()).toContain('150')
    expect(post).not.toHaveBeenCalled()
    await form.get('textarea').setValue(material.evidence)
    await submit.trigger('click')
    await flushPromises()
    expect(post).toHaveBeenCalledWith(base + '/materials', { ...material, publishedAt: publishedAt + '+08:00' })
    wrapper.unmount()
  })

  it('自动供稿授权默认关闭，原图和全文可独立勾选，变更后需重新确认', async () => {
    const { wrapper, button } = await open()
    await wrapper.get('#tab-sources').trigger('click')
    await button('登记来源').trigger('click')
    await flushPromises()
    const form = wrapper.get('.el-dialog')
    const inputs = form.findAll('.el-input__inner')
    await inputs[0]!.setValue(source.name)
    await inputs[1]!.setValue(domain)
    await inputs[2]!.setValue(source.licenseRef)
    await form.get('.time').setValue(source.expiresAt.slice(0, 19))
    const grant = form.get('[data-testid="rights-confirmed"] input')
    await grant.setValue(true)
    await form.get('[data-testid="allow-image"] input').setValue(true)
    const submit = form.findAll('button').find(row => row.text() === '登记来源')!
    expect(submit.attributes('disabled')).toBeDefined()
    await grant.setValue(true)
    await submit.trigger('click')
    await flushPromises()
    expect(post).toHaveBeenCalledWith(base + '/sources', { ...source, allowOriginalImage: true, allowReprint: false })
    wrapper.unmount()
  })

  async function articleInput(data: Desk) {
    const { wrapper, button } = await open(data)
    await button('补充授权原件').trigger('click')
    await flushPromises()
    const form = wrapper.get('.el-dialog')
    const publishedAt = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 19)
    await form.get('.time').setValue(publishedAt)
    const grants = (test: string) => form.get('[data-testid="' + test + '"] input')
    const submit = form.findAll('button').find(row => row.text() === '补充授权原件')!
    return { wrapper, form, grants, submit }
  }

  it('逐篇确认全文授权后保留正文、署名和段落，未提供原图时提示主题封面', async () => {
    const { wrapper, form, grants, submit } = await articleInput({ ...desk, coverReady: true })
    const text = '原文第一段。\n\n原文第二段。'
    await grants('reprint-authorized').setValue(true)
    await form.get('textarea').setValue(text)
    await grants('rights-confirmed').setValue(true)
    await submit.trigger('click')
    await flushPromises()
    expect(post).not.toHaveBeenCalled()
    expect(form.get('[role=alert]').text()).toContain('原作者')
    await form.get('[data-testid="original-author"]').setValue('署名作者')
    await grants('rights-confirmed').setValue(true)
    await submit.trigger('click')
    await flushPromises()
    const message = confirmAction.mock.calls[0]?.[0]?.message
    expect(message).toContain('千问对终稿统一审核一次')
    expect(message).toContain('配图读取失败')
    expect(message).toContain('不能去图发布')
    expect(message).toContain('主题封面')
    expect(post).toHaveBeenCalledWith(base + '/materials', expect.objectContaining({
      title: material.title, evidence: text, reprintAuthorized: true, originalAuthor: '署名作者',
      imageAuthorized: false, coverUrl: null, imageCredit: null, rightsConfirmed: true,
    }))
    wrapper.unmount()
  })

  it('摘要独立核实原图署名，换图后清空授权，不继承来源上限', async () => {
    const { wrapper, form, grants, submit } = await articleInput({
      ...desk, sources: [{ ...active, allowReprint: true, allowOriginalImage: true }],
    })
    await form.get('textarea').setValue(material.evidence)
    await form.get('.cover').setValue(material.coverUrl)
    expect(form.find('[data-testid="image-credit"]').exists()).toBe(false)
    expect(form.find('[data-testid="original-author"]').exists()).toBe(false)
    await grants('image-authorized').setValue(true)
    await grants('rights-confirmed').setValue(true)
    await submit.trigger('click')
    await flushPromises()
    expect(form.get('[role=alert]').text()).toContain('图片署名')
    expect(post).not.toHaveBeenCalled()
    await form.get('[data-testid="image-credit"]').setValue('旧图片署名')
    const next = material.coverUrl!.replace('.jpg', '.png')
    await form.get('.cover').setValue(next)
    expect(submit.attributes('disabled')).toBeDefined()
    expect(form.find('[data-testid="image-credit"]').exists()).toBe(false)
    await grants('image-authorized').setValue(true)
    const credit = form.get('[data-testid="image-credit"]')
    expect((credit.element as HTMLInputElement).value).toBe('')
    await credit.setValue('摄影署名')
    await grants('rights-confirmed').setValue(true)
    await submit.trigger('click')
    await flushPromises()
    expect(post).toHaveBeenCalledWith(base + '/materials', expect.objectContaining({
      reprintAuthorized: false, originalAuthor: null, imageAuthorized: true, imageCredit: '摄影署名', coverUrl: next,
    }))
    wrapper.unmount()
  })

  it('AI 授权供稿未配图且无主题封面时，明确告知纯文字审核通过后可发布', async () => {
    const { wrapper, form, grants, submit } = await articleInput({ ...desk, autoPublish: true, coverReady: false })
    expect(form.text()).toContain('纯文字审核')
    expect(form.get('.time').attributes('placeholder')).toContain('30 天')
    await form.get('textarea').setValue(material.evidence)
    await grants('rights-confirmed').setValue(true)
    await submit.trigger('click')
    await flushPromises()
    const message = confirmAction.mock.calls[0]?.[0]?.message
    expect(message).toContain('纯文字审核')
    expect(message).toContain('千问对终稿统一审核一次')
    expect(message).toContain('审核通过后自动发布到 App')
    expect(post).toHaveBeenCalledWith(base + '/materials', expect.objectContaining({
      coverUrl: null, imageAuthorized: false, imageCredit: null, reprintAuthorized: false,
    }))
    wrapper.unmount()
  })

  it('只对服务端确认的无图稿标注纯文字，不能从旧记录或当前平台配置推断', async () => {
    const { wrapper } = await open({ ...desk, coverReady: true, items: [
      { ...web, status: 'PUBLISHED', coverKind: 'TEXT_ONLY' },
      { ...web, id: 'past', status: 'PUBLISHED', coverKind: null },
      { ...web, id: 'pending', status: 'READY', coverKind: null },
    ] })
    const detail = () => wrapper.get('article').text()
    expect(detail()).toContain('纯文字')
    expect(detail()).not.toContain('配图 ·')
    await wrapper.findAll('.entry')[1]!.trigger('click')
    expect(detail()).not.toContain('纯文字')
    await wrapper.findAll('.entry')[2]!.trigger('click')
    expect(detail()).not.toContain('纯文字')
    wrapper.unmount()
  })

  it('根据服务端实际发布类型和配图来源展示署名，转载不渲染原件或摘要', async () => {
    const result: Item = {
      ...desk.items[0]!, status: 'PUBLISHED', publishingKind: 'REPRINT', coverKind: 'ORIGINAL',
      originalAuthor: '署名作者', imageCredit: '署名摄影者', summary: '不应展示的原件',
    }
    const { wrapper } = await open({ ...desk, items: [
      result, { ...web, publishingKind: 'WEB', coverKind: 'THEME' },
      { ...result, id: 's2', publishingKind: 'SUMMARY', coverKind: 'SUPPLIED' },
      { ...result, id: 's3', publishingKind: 'SUMMARY', coverKind: 'THEME' },
    ] })
    const detail = () => wrapper.get('article').text()
    expect(detail()).toContain('授权原文转载')
    expect(detail()).toContain('署名作者')
    expect(detail()).toContain('授权原图')
    expect(detail()).toContain('署名摄影者')
    expect(detail()).not.toContain('不应展示的原件')
    await wrapper.findAll('.entry')[1]!.trigger('click')
    expect(detail()).toContain('全网独立编稿')
    expect(detail()).toContain('主题封面')
    await wrapper.findAll('.entry')[2]!.trigger('click')
    expect(detail()).toContain('授权摘要')
    expect(detail()).toContain('稿件专用图')
    await wrapper.findAll('.entry')[3]!.trigger('click')
    expect(detail()).toContain('主题封面')
    wrapper.unmount()
  })

  it('撤回前标明影响，刷新失败不允许继续操作旧记录，可手动重试', async () => {
    const { wrapper, button } = await open({ ...desk, canSearch: false, items: [{ ...desk.items[0]!, status: 'PUBLISHED' }] })
    expect(button('联网检索').attributes('disabled')).toBeDefined()
    get.mockRejectedValueOnce(new Error('连接中断'))
    await button('撤回稿件').trigger('click')
    await flushPromises()
    expect(confirmAction).toHaveBeenCalledWith(expect.objectContaining({ danger: true, message: expect.stringContaining(material.title) }))
    expect(post).toHaveBeenCalledWith(base + '/items/first/withdraw', {})
    expect(button('撤回稿件')).toBeUndefined()
    await button('重新加载').trigger('click')
    await flushPromises()
    await wrapper.get('#tab-sources').trigger('click')
    await button('撤销授权').trigger('click')
    await flushPromises()
    expect(confirmAction).toHaveBeenLastCalledWith(expect.objectContaining({ danger: true, message: expect.stringContaining('全部选稿') }))
    expect(post).toHaveBeenCalledWith(base + '/sources/s1/revoke', {})
    wrapper.unmount()
  })
})
