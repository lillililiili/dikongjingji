import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { describe, expect, it, vi } from 'vitest'
import { defineComponent, reactive, ref } from 'vue'

import type { ApiClient } from '@/core/http/api-client'
import MediaField from '@/core/ops/MediaField.vue'
import { probeVideoMeta, type ProbedVideoMeta } from '@/core/ops/media-api'

import BlockEditor from './components/BlockEditor.vue'
import RefsEditor from './components/RefsEditor.vue'
import { createContentOpsApi, type OpsArticle } from './content-api'
import {
  applyProbedVideoMeta,
  articleForm,
  articleProblems,
  articleRequest,
  beijingToIso,
  blockProblem,
  emptyBlock,
  formatDuration,
  idsFromText,
  resetClearedVideoMeta,
  tagsFromText,
  topicForm,
  topicProblems,
  topicRequest,
  videoForm,
  videoProblems,
  videoRequest,
  type BlockForm,
  type RefForm,
} from './content-rules'
import { createRefTargetApi } from './ref-targets'

const EAGLE = 'f2000000-0000-4000-8000-000000000001'
const ROBOT = 'c1000000-0000-4000-8000-000000000001'
const KIT = 'c2000000-0000-4000-8000-000000000101'
const ACTIVITY = 'a2000000-0000-4000-8000-000000000001'

const ARTICLE: OpsArticle = {
  articleId: 'f3000000-0000-4000-8000-000000000001',
  kind: 'CASE',
  title: '一台机器狗如何完成园区夜间巡逻',
  author: { kind: 'PROVIDER', organizationId: EAGLE, name: '鹰眼智能巡检' },
  sponsored: false,
  cityCode: '370500',
  coverUrl: null,
  sample: true,
  status: 'DRAFT',
  publishedAt: null,
  blocks: [
    { type: 'STEPS', text: null, items: [{ title: '白天踏勘，定路线', text: null }], image: null },
    { type: 'IMAGE', text: null, items: [], image: { url: null, alt: '无人机在园区上空巡查', caption: '围墙外侧由无人机补充巡查' } },
  ],
  refs: [{ type: 'PRODUCT', refId: 'c2000000-0000-4000-8000-000000000401', title: '巡检机器狗' }],
  publishMissing: ['coverUrl', 'imageUrl'],
  version: 2,
  updatedAt: '2026-11-23T02:00:00Z',
}

describe('图文表单', () => {
  it('从详情回填表单，再拼回同样的请求体（配图块只带图片字段）', () => {
    const form = articleForm(ARTICLE)
    expect(form.author).toEqual({ kind: 'PROVIDER', organizationId: EAGLE, organizationName: '鹰眼智能巡检', name: '' })
    expect(form.blocks[1]).toMatchObject({ type: 'IMAGE', imageUrl: '', imageAlt: '无人机在园区上空巡查' })

    form.blocks[1]!.imageUrl = ' https://media.example.com/ops-media/a.png '
    const request = articleRequest(form, ARTICLE.version)
    expect(request).toMatchObject({
      kind: 'CASE',
      authorKind: 'PROVIDER',
      authorOrganizationId: EAGLE,
      authorName: null,
      cityCode: '370500',
      coverUrl: null,
      sample: true,
      version: 2,
    })
    expect(request.blocks).toEqual([
      { type: 'STEPS', text: null, items: [{ title: '白天踏勘，定路线', text: null }], imageUrl: null, imageAlt: null, imageCaption: null },
      { type: 'IMAGE', text: null, items: null, imageUrl: 'https://media.example.com/ops-media/a.png', imageAlt: '无人机在园区上空巡查', imageCaption: '围墙外侧由无人机补充巡查' },
    ])
    expect(request.refs).toEqual(ARTICLE.refs)
  })

  it('平台作者写署名、不带机构；新建默认一段正文', () => {
    const form = articleForm()
    expect(form.blocks.map((block) => block.type)).toEqual(['PARAGRAPH'])
    form.kind = 'KNOWLEDGE'
    form.author = { kind: 'PLATFORM', organizationId: EAGLE, organizationName: '', name: ' 东营城市运营中心 ' }
    form.blocks[0]!.text = '  第一段\n第二段 '
    expect(articleRequest(form, null)).toMatchObject({
      authorKind: 'PLATFORM', authorOrganizationId: null, authorName: '东营城市运营中心', cityCode: null, version: null,
      blocks: [{ type: 'PARAGRAPH', text: '第一段\n第二段' }],
    })
  })

  it('提交前挡住：案例要城市、不能平台发布，块的内容和类型要对上，提到的对象 ID 要对', () => {
    const form = articleForm()
    form.author = { kind: 'PLATFORM', organizationId: '', organizationName: '', name: '平台' }
    form.blocks = [emptyBlock('PARAGRAPH'), emptyBlock('FACTS'), emptyBlock('IMAGE')]
    form.refs = [{ key: 'r', type: 'PRODUCT', refId: 'not-a-uuid', title: '狗' }]
    expect(articleProblems(form)).toEqual([
      '案例不能由平台发布，请选服务商或商家',
      '案例要选城市',
      '第 1 块（段落）还没写内容',
      '第 2 块（要点表）至少要一条',
      '第 3 块（正文配图）要写替代文字（图片看不到时读出来的话）',
      '内容中提到的“狗”ID 格式不对',
    ])
  })

  it('一块一块地看：小标题只能一行，配图地址要 https，没地址也能先存', () => {
    const heading: BlockForm = { ...emptyBlock('HEADING'), text: '第一行\n第二行' }
    expect(blockProblem(heading, 1)).toBe('第 1 块（小标题）只能写一行')
    const image: BlockForm = { ...emptyBlock('IMAGE'), imageAlt: '替代', imageUrl: 'http://cdn.example.com/a.png' }
    expect(blockProblem(image, 2)).toBe('第 2 块（正文配图）的图片地址要是 https')
    expect(blockProblem({ ...image, imageUrl: '' }, 2)).toBeNull()
    const steps: BlockForm = { ...emptyBlock('STEPS'), items: [{ key: 'a', title: '', text: '只有说明' }] }
    expect(blockProblem(steps, 3)).toBe('第 3 块（步骤）每条都要有标题')
  })
})

describe('视频表单', () => {
  it('话题去掉 # 和重复，时长、排序和地址要合格', () => {
    expect(tagsFromText('#航拍  黄河口,航拍，#无人机')).toEqual(['航拍', '黄河口', '无人机'])
    const form = videoForm()
    form.title = '4K 航拍黄河口'
    form.author = { kind: 'PROVIDER', organizationId: EAGLE, organizationName: '鹰眼智能巡检', name: '' }
    form.cityCode = '370500'
    form.tagsText = '#航拍 黄河口'
    form.rank = 60
    form.durationSeconds = 95
    expect(videoProblems(form)).toEqual([])
    expect(videoRequest(form, 3)).toMatchObject({ tags: ['航拍', '黄河口'], rank: 60, playUrl: null, version: 3 })
    form.playUrl = 'http://cdn.example.com/a.mp4'
    form.durationSeconds = 0
    expect(videoProblems(form)).toEqual(['时长要在 1–3600 秒', '播放地址要是 https'])
    expect(formatDuration(95)).toBe('1:35')
  })
})

describe('专题表单', () => {
  it('挂的 ID 一行一个，去重并检查格式；商家内容要商品 ID 和发布商家', () => {
    expect(idsFromText(`${ACTIVITY}\n\n${ACTIVITY.toUpperCase()}, bad`)).toEqual({
      ids: [ACTIVITY], invalid: ['bad'], repeated: [ACTIVITY.toUpperCase()],
    })
    const form = topicForm()
    expect(form.publisher.kind).toBe('PLATFORM')
    form.title = '黄河口低空体验季'
    form.publisher.name = '东营城市运营中心'
    form.cityCode = '370500'
    form.startsOn = '2026-11-01'
    form.endsOn = '2026-11-30'
    form.activityIdsText = ACTIVITY
    form.merchantItems = [{ key: 'm', productId: KIT.toUpperCase(), merchantOrganizationId: ROBOT, merchantName: '示例机器人商家' }]
    expect(topicProblems(form)).toEqual([])
    expect(topicRequest(form, null)).toMatchObject({
      publisherKind: 'PLATFORM', publisherName: '东营城市运营中心', activityIds: [ACTIVITY], venueIds: [], articleIds: [],
      merchantItems: [{ productId: KIT, merchantOrganizationId: ROBOT }],
    })
    form.endsOn = '2026-10-01'
    form.merchantItems.push({ key: 'n', productId: KIT, merchantOrganizationId: '', merchantName: '' })
    expect(topicProblems(form)).toEqual([
      '结束日期不能早于开始日期',
      '商家内容要选发布商家',
      '商家内容的同一件商品只能挂一次',
    ])
  })

  it('定时发布按北京时间拼出带 +08:00 的时间', () => {
    expect(beijingToIso('2026-11-25 09:30')).toBe('2026-11-25T09:30:00+08:00')
    expect(beijingToIso('11/25 09:30')).toBeNull()
  })
})

describe('接口拼法', () => {
  function recorder() {
    const calls: Array<[string, string, unknown]> = []
    const http = {
      async request() { return undefined },
      async get(path: string, query?: unknown) { calls.push(['GET', path, query]); return undefined },
      async post(path: string, body?: unknown) { calls.push(['POST', path, body]); return undefined },
      async put(path: string, body?: unknown) { calls.push(['PUT', path, body]); return undefined },
      async delete(path: string, options?: unknown) { calls.push(['DELETE', path, options]); return undefined },
      async download() { return { blob: new Blob(), fileName: null } },
    } as unknown as ApiClient
    return { calls, api: createContentOpsApi(http) }
  }

  it('三类内容各走自己的路径，上线带版本号和发布时间', async () => {
    const { calls, api } = recorder()
    await api.articles({ keyword: ' 机器狗 ', kind: 'CASE', cityCode: '370500', status: '' }, 2, 10)
    await api.publishArticle(ARTICLE.articleId, 2, '2026-11-25T09:30:00+08:00')
    await api.offlineVideo('v/1', 4)
    await api.publishTopic('t1', 0)
    await api.deleteDraft('topics', 't/1', 3)
    expect(calls).toEqual([
      ['GET', '/api/v1/ops/content/articles', { keyword: '机器狗', kind: 'CASE', cityCode: '370500', status: '', page: 2, size: 10 }],
      ['POST', `/api/v1/ops/content/articles/${ARTICLE.articleId}/publish`, { version: 2, publishAt: '2026-11-25T09:30:00+08:00' }],
      ['POST', '/api/v1/ops/content/videos/v%2F1/offline', { version: 4 }],
      ['POST', '/api/v1/ops/content/topics/t1/publish', { version: 0 }],
      ['DELETE', '/api/v1/ops/content/topics/t%2F1', { query: { version: 3 } }],
    ])
  })
})

describe('正文块编辑器', () => {
  it('加一块配图、换类型、上移和删除都直接改表单里的数组', async () => {
    const blocks = reactive<BlockForm[]>([{ ...emptyBlock('PARAGRAPH'), text: '第一段' }, emptyBlock('STEPS')])
    const wrapper = mount(BlockEditor, { props: { blocks }, global: { plugins: [ElementPlus] } })

    await wrapper.get('[data-testid="add-block-IMAGE"]').trigger('click')
    expect(blocks.map((block) => block.type)).toEqual(['PARAGRAPH', 'STEPS', 'IMAGE'])
    expect(wrapper.text()).toContain('要写替代文字')
    expect(wrapper.text()).toContain('3 / 40 块')

    const moveUp = wrapper.get('[data-testid="block-2"]').findAll('button').find((button) => button.text() === '上移')
    await moveUp!.trigger('click')
    expect(blocks.map((block) => block.type)).toEqual(['PARAGRAPH', 'IMAGE', 'STEPS'])

    const remove = wrapper.get('[data-testid="block-0"]').findAll('button').find((button) => button.text() === '删除')
    await remove!.trigger('click')
    expect(blocks.map((block) => block.type)).toEqual(['IMAGE', 'STEPS'])
  })
})

describe('视频元数据自动探测与回填', () => {
  it('探测秒数四舍五入并钳制在 1–3600 秒，宽高有效时自动同步横竖屏', () => {
    const form = videoForm()
    expect(form.durationSeconds).toBe(60)
    expect(form.orientation).toBe('PORTRAIT')

    applyProbedVideoMeta(form, { duration: 14.6, width: 1920, height: 1080 })
    expect(form.durationSeconds).toBe(15)
    expect(form.orientation).toBe('LANDSCAPE')

    applyProbedVideoMeta(form, { duration: 0.2, width: 720, height: 1280 })
    expect(form.durationSeconds).toBe(1)
    expect(form.orientation).toBe('PORTRAIT')

    // 未知宽高时不覆盖运营已选方向；超长视频钳制到上限 3600 秒
    form.orientation = 'LANDSCAPE'
    applyProbedVideoMeta(form, { duration: 4200, width: 0, height: 0 })
    expect(form.durationSeconds).toBe(3600)
    expect(form.orientation).toBe('LANDSCAPE')

    // 点击“清除”重置回默认 60 秒和竖屏
    resetClearedVideoMeta(form)
    expect(form.durationSeconds).toBe(60)
    expect(form.orientation).toBe('PORTRAIT')
  })

  it('probeVideoMeta 读取浏览器 video 元数据并在完成后释放临时地址，异常或直播流返回 null', async () => {
    const previousCreate = URL.createObjectURL
    const previousRevoke = URL.revokeObjectURL
    const createUrl = vi.fn(() => 'blob:mock-video')
    const revokeUrl = vi.fn()
    URL.createObjectURL = createUrl
    URL.revokeObjectURL = revokeUrl
    try {
      const meta = await probeVideoMeta(new Blob(['mp4'], { type: 'video/mp4' }), {
        createVideo: () => {
          const fake = {
            preload: '',
            muted: false,
            duration: 18.4,
            videoWidth: 1080,
            videoHeight: 1920,
            onloadedmetadata: null as (() => void) | null,
            onerror: null as (() => void) | null,
            removeAttribute: vi.fn(),
            load: vi.fn(),
          }
          Object.defineProperty(fake, 'src', {
            set() {
              queueMicrotask(() => fake.onloadedmetadata?.())
            },
          })
          return fake as unknown as HTMLVideoElement
        },
      })
      expect(meta).toEqual({ duration: 18.4, width: 1080, height: 1920 })
      expect(createUrl).toHaveBeenCalledTimes(1)
      expect(revokeUrl).toHaveBeenCalledWith('blob:mock-video')

      const failed = await probeVideoMeta('https://cdn.example.com/broken.mp4', {
        createVideo: () => {
          const fake = {
            onloadedmetadata: null as (() => void) | null,
            onerror: null as (() => void) | null,
            removeAttribute: vi.fn(),
            load: vi.fn(),
          }
          Object.defineProperty(fake, 'src', {
            set() {
              queueMicrotask(() => fake.onerror?.())
            },
          })
          return fake as unknown as HTMLVideoElement
        },
      })
      expect(failed).toBeNull()
    } finally {
      URL.createObjectURL = previousCreate
      URL.revokeObjectURL = previousRevoke
    }
  })

  it('MediaField 仅在主动上传或使用新地址时抛出 videoMeta，粘贴本平台 /ops-media 地址先走受控预览拉取 Blob，清除会取消在途探测', async () => {
    const uploadedUrl = 'https://media.example.com/ops-media/11111111-1111-4111-8111-111111111111.mp4'
    const pastedOpsFileName = '22222222-2222-4222-8222-222222222222.mp4'
    const pastedOpsUrl = `https://media.example.com/ops-media/${pastedOpsFileName}`
    const previewBlob = new Blob(['ops-mp4'], { type: 'video/mp4' })
    const upload = vi.fn().mockResolvedValue({
      url: uploadedUrl,
      fileName: '11111111-1111-4111-8111-111111111111.mp4',
      kind: 'VIDEO' as const,
      contentType: 'video/mp4',
      sizeBytes: 1024,
    })
    const preview = vi.fn().mockResolvedValue({ blob: previewBlob, fileName: pastedOpsFileName })
    let resolveTypedProbe: ((value: ProbedVideoMeta | null) => void) | null = null
    const probeVideo = vi.fn((source: Blob | string) => {
      if (source === previewBlob) return Promise.resolve({ duration: 27.8, width: 720, height: 1280 })
      if (source instanceof Blob) return Promise.resolve({ duration: 15.2, width: 1920, height: 1080 })
      return new Promise<ProbedVideoMeta | null>((resolve) => {
        resolveTypedProbe = resolve
      })
    })

    const wrapper = mount(MediaField, {
      props: {
        modelValue: 'https://cdn.example.com/existing.mp4',
        kind: 'VIDEO',
        api: { upload, preview },
        probeVideo,
      },
      global: { plugins: [ElementPlus], stubs: { MediaPreview: true } },
    })

    // 初始加载已有视频详情不触发探测
    await flushPromises()
    expect(probeVideo).not.toHaveBeenCalled()
    expect(wrapper.emitted('videoMeta')).toBeUndefined()

    // 本地上传 MP4：同时回填地址和时长元数据
    const fileInput = wrapper.get('input[type="file"]')
    const mp4 = new File([new Uint8Array(128)], 'demo.mp4', { type: 'video/mp4' })
    Object.defineProperty(fileInput.element, 'files', { value: [mp4], configurable: true })
    await fileInput.trigger('change')
    await flushPromises()
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual([uploadedUrl])
    expect(wrapper.emitted('videoMeta')?.[0]).toEqual([{ duration: 15.2, width: 1920, height: 1080 }])

    // 粘贴本平台 /ops-media/ 受控地址：先经 preview 下载 Blob 再探测元数据
    const urlInput = wrapper.get('input[placeholder="或粘贴受控 https 地址"]')
    await urlInput.setValue(pastedOpsUrl)
    await wrapper.findAll('button').find((button) => button.text() === '使用')!.trigger('click')
    await flushPromises()
    expect(preview).toHaveBeenCalledWith(pastedOpsFileName)
    expect(wrapper.emitted('videoMeta')?.[1]).toEqual([{ duration: 27.8, width: 720, height: 1280 }])

    // 粘贴外部 https 地址后立即点“清除”：抛出 cleared 事件且晚到的探测结果被丢弃
    await urlInput.setValue('https://cdn.example.com/new.mp4')
    await wrapper.findAll('button').find((button) => button.text() === '使用')!.trigger('click')
    await wrapper.findAll('button').find((button) => button.text() === '清除')!.trigger('click')
    resolveTypedProbe!({ duration: 42, width: 720, height: 1280 })
    await flushPromises()
    expect(wrapper.emitted('cleared')).toHaveLength(1)
    expect(wrapper.emitted('videoMeta')).toHaveLength(2)
  })
})

describe('内容中提到（远程搜索与同城可见性提示）', () => {
  it('按城市走同城有效供给检索，无城市知识图文走各模块已上架目录，满 30 条时按真实名称精确复查可见性', async () => {
    const calls: Array<[string, unknown]> = []
    const thirtyItems = Array.from({ length: 30 }, (_, index) => ({
      id: `c2000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
      name: `候选商品 ${index + 1}`,
      detail: '标价购买',
    }))
    const hiddenBeyond30 = 'c2000000-0000-4000-8000-000000000099'
    const http = {
      async get(path: string, query?: Record<string, unknown>) {
        calls.push([path, query])
        if (path === '/api/v1/ops/home/promotions/targets') {
          if (query?.q === '四足巡检机器狗 X20') {
            return { items: [{ id: hiddenBeyond30, name: '四足巡检机器狗 X20', detail: '标价购买' }] }
          }
          return { items: thirtyItems }
        }
        if (path === `/api/v1/ops/catalog/products/${hiddenBeyond30}`) {
          return { product: { productId: hiddenBeyond30, name: '四足巡检机器狗 X20' } }
        }
        if (path === '/api/v1/ops/inspection/services') {
          return { items: [{ serviceId: EAGLE, title: '园区夜间巡检', categoryName: '园区安防', providerName: '鹰眼' }] }
        }
        return { items: [] }
      },
    } as unknown as ApiClient

    const api = createRefTargetApi(http)

    // 有城市时巡检服务映射为 INSPECTION
    await api.search('INSPECTION_SERVICE', '370500', '园区')
    expect(calls[0]).toEqual([
      '/api/v1/ops/home/promotions/targets',
      { cityCode: '370500', type: 'INSPECTION', q: '园区' },
    ])

    // 无城市时退回模块已上架列表
    const globalItems = await api.search('INSPECTION_SERVICE', '', '园区')
    expect(globalItems).toEqual([{ id: EAGLE, name: '园区夜间巡检', detail: '园区安防' }])

    // 首批满 30 条且运营改过展示简称时，通过详情真实名称复查仍识别为本城可见
    const visibility = await api.checkCityVisibility('PRODUCT', '370500', hiddenBeyond30, thirtyItems)
    expect(visibility).toBe('visible')
  })

  it('下拉选择自动回填 ID 与展示名称，跨城不可见时给出黄色提示且不污染表单 dirty 快照，支持切换手填 ID', async () => {
    const dongyingProduct = { id: KIT, name: '东营巡检机器狗套装', detail: '标价购买' }
    const jinanProduct = { id: 'c2000000-0000-4000-8000-000000000202', name: '济南测绘无人机', detail: '可询价' }
    const api = {
      search: vi.fn(async (_type, cityCode: string) => (cityCode === '370500' ? [dongyingProduct] : [jinanProduct])),
      checkCityVisibility: vi.fn(async (_type, cityCode: string, refId: string) => {
        if (cityCode === '370500' && refId.toLowerCase() === KIT) return 'visible' as const
        if (cityCode === '370100' && refId.toLowerCase() === jinanProduct.id) return 'visible' as const
        return 'invisible' as const
      }),
    }

    const Host = defineComponent({
      components: { RefsEditor },
      setup() {
        const cityCode = ref('370500')
        const refs = reactive<RefForm[]>([{ key: 'r1', type: 'PRODUCT', refId: KIT, title: '同款机器狗' }])
        return { cityCode, refs, api }
      },
      template: '<RefsEditor :refs="refs" :city-code="cityCode" city-required :api="api" />',
    })

    const wrapper = mount(Host, {
      global: { plugins: [ElementPlus] },
      attachTo: document.body,
    })
    try {
      const snapshotBefore = JSON.stringify(wrapper.vm.refs)
      await flushPromises()
      // 东营可见：无跨城警告，且未改动表单对象任何字段（不会误触 dirty）
      expect(wrapper.find('[data-testid="ref-city-warning"]').exists()).toBe(false)
      expect(JSON.stringify(wrapper.vm.refs)).toBe(snapshotBefore)

      // 切换城市到济南：原东营商品在济南不可见，出现黄色提示，仍不篡改表单原值
      wrapper.vm.cityCode = '370100'
      await flushPromises()
      expect(wrapper.find('[data-testid="ref-city-warning"]').exists()).toBe(true)
      expect(wrapper.get('[data-testid="ref-city-warning"]').text()).toContain('当前城市不可见')
      expect(JSON.stringify(wrapper.vm.refs)).toBe(snapshotBefore)

      // 打开下拉框直接选中济南商品：自动更新 refId 与展示名称，消除警告，且不重复触发 checkCityVisibility
      const checksBeforePick = api.checkCityVisibility.mock.calls.length
      await wrapper.get('[aria-label="关联对象"]').trigger('click')
      await flushPromises()
      const options = Array.from(document.querySelectorAll<HTMLElement>('.refs-editor-target-options [role=option]'))
      const jinanOption = options.find((el) => el.textContent?.includes('济南测绘无人机'))
      expect(jinanOption).toBeTruthy()
      jinanOption!.click()
      await flushPromises()
      expect(wrapper.vm.refs[0]).toMatchObject({
        type: 'PRODUCT',
        refId: jinanProduct.id,
        title: '济南测绘无人机',
      })
      expect(wrapper.find('[data-testid="ref-city-warning"]').exists()).toBe(false)
      expect(api.checkCityVisibility).toHaveBeenCalledTimes(checksBeforePick)

      // 点击“加一项”新增第 2 行时，第 1 行已核验签名未变，不会重复发请求
      const searchesBeforeAdd = api.search.mock.calls.length
      await wrapper.findAll('button').find((button) => button.text() === '加一项')!.trigger('click')
      await flushPromises()
      expect(api.search).toHaveBeenCalledTimes(searchesBeforeAdd)
      expect(api.checkCityVisibility).toHaveBeenCalledTimes(checksBeforePick)

      // 切换“手填 ID”模式粘贴带首尾空格的 UUID，再切回“搜索选择”时自动去掉首尾空格
      await wrapper.get('[data-testid="ref-row-0"] [data-testid="ref-toggle-mode"]').trigger('click')
      const manualInput = wrapper.get('[data-testid="ref-row-0"] [data-testid="ref-manual-id"]')
      await manualInput.setValue(`  ${jinanProduct.id}  `)
      await wrapper.get('[data-testid="ref-row-0"] [data-testid="ref-toggle-mode"]').trigger('click')
      await flushPromises()
      expect(wrapper.vm.refs[0]!.refId).toBe(jinanProduct.id)
    } finally {
      wrapper.unmount()
    }
  })
})
