import { describe, expect, it, vi } from 'vitest'
import { buildMenu } from '@/core/navigation/module'
import { partnersModule } from './partners-module'
import { duplicate, resourcePayload, type Resource } from './desk'

vi.mock('@/core/http',()=>({http:{}}))
vi.mock('@/core/auth/token-store',()=>({tokenStore:{generation:0}}))
vi.mock('element-plus',()=>({ElMessage:{},ElMessageBox:{}}))

const published:Resource={
  id:'partner',name:'  联合培训 ',summary:' 航拍体验 ',cityCode:'370100',cityName:'济南市',kind:'培训机构合作',
  proof:'  授权记录一 ',expires:'2027-08-01',status:'已上架',version:5,updated:'2026-12-31T00:00:00Z',
}

describe('合作中心运营台',()=>{
  it('仅平台运营角色能够通过菜单及直达地址读取申请或管理资源',()=>{
    const paths=['/partners/requests','/partners/resources']
    expect(buildMenu([partnersModule],['PLATFORM_OPERATOR']).flatMap(g=>g.items.map(item=>item.path))).toEqual(paths)
    expect(buildMenu([partnersModule],['CUSTOMER','PLATFORM_SUPPORT','SERVICE_PROVIDER','PROVIDER_ADMIN'])).toEqual([])
    expect(partnersModule.routes.map(r=>r.path)).toEqual(paths)
    for(const route of partnersModule.routes)expect(route.meta?.roles).toEqual(['PLATFORM_OPERATOR'])
  })

  it('复制到其他城市只带可编辑文案，重新选择城市并重新确认授权',()=>{
    const copy=duplicate(published)
    expect(copy).toEqual({id:'',name:published.name,summary:published.summary,kind:published.kind,
      cityCode:'',proof:'',expires:null,status:'草稿',version:0,updated:''})
    expect(resourcePayload(copy,false,true)).toEqual({id:null,name:'联合培训',summary:'航拍体验',kind:published.kind,
      cityCode:'',proof:'',expires:null,status:'草稿',version:0,confirmed:false})
    expect(published.proof.trim()).toBe('授权记录一')
  })

  it('上架传入本次显式确认和来源版本，保存草稿不继承上次确认',()=>{
    const payload=resourcePayload(published,true,true)
    expect(payload).toEqual({id:'partner',version:5,kind:'培训机构合作',name:'联合培训',summary:'航拍体验',
      cityCode:'370100',proof:'授权记录一',expires:'2027-08-01',status:'已上架',confirmed:true})
    expect(resourcePayload(published,true,false).confirmed).toBe(false)
    expect(resourcePayload(published,false,true).confirmed).toBe(false)
  })
})
