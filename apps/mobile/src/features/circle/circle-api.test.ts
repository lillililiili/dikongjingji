import { beforeEach, describe, expect, it, vi } from 'vitest'
import { normalizeInspectionReturnUrl } from '../inspection/navigation/inspection-routes'
import { api, path, queryString, stamp, submission } from './circle'
import { circleMediaPath } from './circle-media'

const { request, auth } = vi.hoisted(() => ({
  request: vi.fn(), auth: vi.fn<[], string | null>(),
}))
vi.mock('../inspection/data/service-flow/uni-booking-http-client', () => ({ publicRequest: request }))
vi.mock('../inspection/application/service-flow/booking-auth-context', () => ({
  onBookingSessionChanged: () => () => {}, getBookingAuthContext: () => ({ getAccessToken: auth }), sameBookingRequestOwner: (a: string, b: string) => a === b,
}))

describe('飞行圈客户端', () => {
  beforeEach(() => {
    request.mockReset()
    auth.mockReset().mockReturnValue('temporary-client')
  })
  it('关键字按值编码，客户请求使用当前令牌、独立身份和服务端分页', async () => {
    request.mockResolvedValue({ items: [] })
    await api('feed', { keyword:'河口&cityCode=ALL', sort:'HOT', cityCode:'370500' }, 2)
    const call = request.mock.calls[0][0]
    expect(call.headers).toEqual({ Authorization:'Bearer temporary-client', 'X-Circle-Identity':'CUSTOMER' })
    expect(call.url).toBe('/api/v1/circle/feed?keyword=%E6%B2%B3%E5%8F%A3%26cityCode%3DALL&sort=HOT&cityCode=370500&page=2&size=15')
    expect(queryString({empty:'',skip:undefined})).toBe('')
  })
  it('访客没有授权头，写入前必须登录', async () => {
    auth.mockReturnValue(null)
    request.mockResolvedValue({items:[]})
    await api('feed')
    expect(request.mock.calls[0][0].headers).toEqual({'X-Circle-Identity':'CUSTOMER'})
    await expect(submission('comment')({body:'提问'})).rejects.toThrow('请先登录')
    expect(request).toHaveBeenCalledTimes(1)
  })
  it('切换登录后丢弃上一账号的收件箱', async () => {
    request.mockImplementationOnce(async () => { auth.mockReturnValue('other'); return {notes:[]} })
    await expect(api('inbox')).rejects.toThrow('账号已切换')
  })
  it('另一标签换了用户，打开时填写的投稿与私信都不得沿新令牌提交', async () => {
    const post = submission('save')
    const message = submission('send')
    auth.mockReturnValue('other')
    await expect(post({title:'先前的草稿'})).rejects.toThrow('账号已切换')
    await expect(message({body:'先前的私信'})).rejects.toThrow('账号已切换')
    expect(request).not.toHaveBeenCalled()
  })
  it.each(['save','comment','send'] as const)('%s 相同内容超时复用命令键，成功或改稿后轮换', async endpoint => {
    const send = submission(endpoint)
    request.mockRejectedValueOnce(new Error('中断')).mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('中断')).mockResolvedValueOnce({})
    await expect(send({body:'A'})).rejects.toThrow()
    await send({body:'A'})
    await expect(send({body:'A'})).rejects.toThrow()
    await send({body:'B'})
    const keys = request.mock.calls.map(([call]) => call.headers['Idempotency-Key'])
    expect(keys[0]).toMatch(/^[\da-f-]{36}$/)
    expect(keys[0]).toBe(keys[1])
    expect(keys[1]).not.toBe(keys[2])
    expect(keys[2]).not.toBe(keys[3])
  })
  it('只允许圈内媒体的规范相对地址，不给外链和带参数地址附加身份', () => {
    const local = '/api/v1/circle/media/9ee58424-457e-4933-983f-96c97ccc45b3'
    expect(circleMediaPath(local)).toBe(true)
    for (const bad of ['', 'https://example.invalid' + local,local+'?q=x',local+'/..',local+'#']) {
      expect(circleMediaPath(bad)).toBe(false)
    }
  })
  it('登录回跳只恢复本次所需参数，时间按北京时区展示', () => {
    expect(normalizeInspectionReturnUrl(path('post',{id:'post1',owner:'other'}))).toBe('/pages/circle/post?id=post1')
    expect(normalizeInspectionReturnUrl(path('edit',{id:'post1',cityCode:'370500'}))).toBe('/pages/circle/edit?id=post1&cityCode=370500')
    expect(normalizeInspectionReturnUrl(path('chat',{userId:'user1',phone:'secret'}))).toBe('/pages/circle/chat?userId=user1')
    expect(normalizeInspectionReturnUrl(path('link',{grantId:'should-not-forward',code:'123456'}))).toBe('/pages/circle/link')
    expect(normalizeInspectionReturnUrl(path('inbox'))).toBe('/pages/circle/inbox')
    expect(stamp('2026-12-31T16:15:00Z')).toBe('01-01 00:15')
  })
})
