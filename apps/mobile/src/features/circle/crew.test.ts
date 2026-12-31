import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createDemandForm } from '../demand/application/demand-form'
import { canProceed, crewSource, crewOptions, crewCommand, crewRows, toCrewDemand, type Crew } from './crew'

const { request, auth } = vi.hoisted(() => ({
  request: vi.fn(), auth: vi.fn<[], string | null>(),
}))
vi.mock('../inspection/data/service-flow/uni-booking-http-client', () => ({ publicRequest: request }))
vi.mock('../inspection/application/service-flow/booking-auth-context', () => ({
  onBookingSessionChanged: () => () => {},
  getBookingAuthContext: () => ({ getAccessToken: auth }), sameBookingRequestOwner: (a:string,b:string) => a===b,
}))

describe('作业邀请和主飞手安排', () => {
  beforeEach(() => {
    request.mockReset()
    auth.mockReset().mockReturnValue('crew-customer')
  })
  it('区分工作名片与本人帖，不透传机构或其他身份参数', async () => {
    expect(() => crewSource({})).toThrow()
    expect(() => crewSource({postId:'a',userId:'b'})).toThrow()
    const extra = {userId:'person&org=other',grantId:'refused'}
    request.mockResolvedValue({canInvite:true})
    await crewOptions(extra)
    expect(request.mock.calls[0][0].url).toBe('/api/v1/crew/options?userId=person%26org%3Dother')
    expect(request.mock.calls[0][0].headers).toEqual({'X-Circle-Identity':'CUSTOMER',Authorization:'Bearer crew-customer'})
  })
  for (const [type,serviceMethod] of [['AERIAL','UAV_AERIAL'],['SURVEY','UAV_SURVEY'],['INSPECTION','UAV']] as const)
  it('只提交 '+type+' 的无人机方式', async () => {
    const form=createDemandForm(type,{code:'370500',name:'东营市'})
    expect(()=>toCrewDemand(form)).toThrow()
    const demand=toCrewDemand({...form,address:'作业区',scope:'沿河步道'})
    expect(demand.serviceMethod).toBe(serviceMethod)
    expect(demand.invitedProviderIds).toEqual([])
    expect(demand.deliverables).toEqual(form.deliverables)
    const send=crewCommand('create')
    request.mockResolvedValue({demandId:'real-demand'})
    await send({postId:'my-post',requested:1,demand})
    expect(request.mock.calls[0][0].data).toEqual({postId:'my-post',requested:1,demand})
  })
  it('维护与技术支持不可派飞行作业',()=>{
    for (const job of ['MAINTENANCE','TECH_SUPPORT'] as const) {
      const form=createDemandForm(job,{code:'370500',name:'东营市'})
      expect(()=>toCrewDemand({...form,address:'作业区',scope:'沿河步道'})).toThrow()
    }
  })
  it('未关联安排的普通需求继续选择，需协调或换人未确认时不放行',()=>{
    const row={status:'OK',closed:false} as Crew
    expect(canProceed([])).toBe(true)
    expect(canProceed([row])).toBe(true)
    for (const status of ['WAIT','REVIEW','CHANGE'] as const) expect(canProceed([row,{...row,status}])).toBe(false)
    expect(canProceed([{...row,closed:true}])).toBe(false)
  })
  it('指定批次及修订号，超时重试复用命令键，账号切换后停止操作',async()=>{
    request.mockResolvedValueOnce({items:[]}).mockRejectedValueOnce(new Error('中断')).mockResolvedValueOnce({items:[]})
    await crewRows({taskId:'work-1'})
    const change=crewCommand('change')
    const input={id:'a',rev:3,action:'reject' as const}
    await expect(change(input)).rejects.toThrow('中断')
    await change(input)
    expect(request.mock.calls[0][0].url).toBe('/api/v1/crew/one?taskId=work-1&page=1&size=20')
    const key=(n:number)=>request.mock.calls[n][0].headers['Idempotency-Key']
    expect(key(1)).toMatch(/^[\da-f-]{36}$/)
    expect(key(1)).toBe(key(2))
    auth.mockReturnValue('different')
    await expect(change(input)).rejects.toThrow('账号已切换')
    expect(request).toHaveBeenCalledTimes(3)
  })
})
