import { beforeEach, describe, expect, it, vi } from 'vitest'
import { messageTargetUrl } from '../../app-shell/navigation/message-destination'
import { applyFor, home, mine, partnerRoute, signupUrl, supplement, validForm, type RecordItem } from './partner-api'

const session=vi.hoisted(()=>({ current:'customer-a',request:vi.fn() }))
vi.mock('../inspection/application/service-flow/booking-auth-context',()=>({
  getBookingAuthContext:()=>({getAccessToken:()=>session.current}),
  sameBookingRequestOwner:(owner:string,current:string)=>owner===current,
}))
vi.mock('../inspection/data/service-flow/uni-booking-http-client',()=>({publicRequest:session.request}))

const form={kind:'渠道合作',cityCode:'370100',contact:'联测',phone:'19900000002',company:'',intro:'飞行培训',consent:true}
const commandId='85f66aba-136c-4c77-b9c5-10ef4a5f9c20'
const resource={id:'4ec66d78-7d71-4b7b-9364-69edebc039d6',version:2,name:'设备推广',kind:'渠道合作',cityCode:'ALL',summary:'说明'}

describe('合作中心客户申请',()=>{
  beforeEach(()=>{session.current='customer-a';session.request.mockReset()})

  it('检查意向、电话和回访同意，不要求个人填机构',()=>{
    expect(validForm(form)).toBe('')
    for(const diff of [{consent:false},{phone:'1990'},{contact:' '},{intro:'\t'},{cityCode:''}]) {
      expect(validForm({...form,...diff})).not.toBe('')
    }
  })

  it('公开资源不传身份，申请使用同一命令号和资源版本重试',async()=>{
    await home('370100&cityCode=all')
    expect(session.request).toHaveBeenCalledWith({url:'/api/v1/partners/home?cityCode=370100%26cityCode%3Dall',method:'GET',headers:{},data:undefined})
    for(let i=0;i<2;i++)await applyFor(session.current,form,commandId,resource)
    const submission={url:'/api/v1/partners/apply',method:'POST',headers:{Authorization:'Bearer customer-a'},
      data:{...form,commandId,resourceId:resource.id,resourceVersion:2}}
    expect(session.request).toHaveBeenNthCalledWith(2,submission)
    expect(session.request).toHaveBeenNthCalledWith(3,submission)
  })

  it('未登录及切换账号后不能提交，异步响应也要核验身份',async()=>{
    await expect(mine(null,1,'')).rejects.toThrow('登录账号已变更')
    await expect(applyFor('old-owner',form,commandId)).rejects.toThrow('登录账号已变更')
    expect(session.request).not.toHaveBeenCalled()
    session.request.mockImplementationOnce(async()=>{session.current='customer-b';return {items:[form]}})
    await expect(mine('customer-a',1,commandId)).rejects.toThrow('登录账号已变更')
  })

  it('消息只定位该记录，补充只带申请 ID、版本与补充信息',async()=>{
    expect(messageTargetUrl({type:'PARTNER_REQUEST',id:commandId,subId:null})).toBe(partnerRoute+'?tab=mine&focus='+commandId)
    await mine(session.current,2,commandId)
    expect(session.request).toHaveBeenCalledWith(expect.objectContaining({url:'/api/v1/partners/mine?page=2&focus='+commandId}))
    const item:RecordItem={...form,id:commandId,version:5,history:[],status:'待补充',source:'',cityName:'济南'}
    await supplement(session.current,item,' 已补充 ')
    expect(session.request).toHaveBeenLastCalledWith(expect.objectContaining({data:{id:commandId,version:5,reply:'已补充'}}))
  })

  it('入驻仅允许已配置的工作台注册页，不带令牌、身份或回跳参数',()=>{
    const trusted='https://admin.test/signup'
    const local='http://127.0.0.1:17994/signup'
    expect(signupUrl(trusted,false)).toBe(trusted)
    expect(signupUrl(local,true)).toBe(local)
    for(const url of [local,'',trusted+'?auth=a',trusted+'#123','https://trusted@else.test/signup','http://invalid.test/signup']) {
      expect(signupUrl(url,false)).toBe('')
    }
  })
})
