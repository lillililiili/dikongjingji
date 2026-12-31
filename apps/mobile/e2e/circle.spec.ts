import { expect, test } from '@playwright/test'
import { testOrigin } from './support/test-stack'

const city = { code:'370500',name:'东营市',pinyin:'dongying',initials:'dy',provinceCode:'370000',provinceName:'山东省',serviceStatus:'OPEN' }
const person = {
  userId:'2c62a13a-2dca-4f02-b278-a0ccd894e479', name:'河口拾光', avatarUrl:'', bio:'记录河口的自然风光与城市变化。',
  cityCode:city.code,cityName:city.name, skills:['航拍','测绘'],equipment:'DJI Air 3', works:[], mine:false,
  following:false,blocked:false,verified:true,certified:true,isPilot:true,followers:2,followingCount:1,banned:false,version:1,
}
const me = { ...person, userId:'7d25df46-f7bc-4428-b13d-42ebc691732c', name:'飞行日记', mine:true }
const post = {
  id:'ab15abe9-605c-41c1-be35-931670dfeb6d', category:'TECH',categoryName:'技术交流',title:'东营日落时如何控制曝光？',
  body:'拍摄芦苇荡和水面的逆光场景，如何保留天空和水面的细节？',cityCode:city.code,cityName:city.name,images:[],
  video:'', author:person, status:'PUBLISHED',budget:'',workTime:'',reason:'',createdAt:'2026-12-30T09:35:00+08:00',
  expiresAt:'2027-02-02T23:59:59+08:00',pinned:false,recommended:true,likes:0,comments:0,favorites:2,liked:false,favorited:false,mine:false,version:1,
}
const categories = [['SHARE','普通分享'],['PROJECT','找项目'],['PILOT','找飞手'],['EQUIPMENT','找设备'],['TRANSFER','设备转让'],['TECH','技术交流'],['TRAINING','培训交流'],['PARTNER','资源合作']].map(([code,label])=>({code,label,enabled:true}))

for (const pilot of [false,true]) {
  test((pilot?'飞手':'客户')+'飞行圈筛选、互动、资料确认、提审、通知与私信', async ({page,baseURL},info) => {
    test.skip(pilot && !process.env.E2E_PILOT_URL,'请指定独立飞手测试地址')
    const origin = pilot ? testOrigin(process.env.E2E_PILOT_URL,5198) : baseURL!
    const account = pilot ? 'pilot' : 'inspection'
    await page.addInitScript(key=>localStorage.setItem(key+'.accessToken','circle-local-test'), account)
    const note = { id:'note-current', body:'帖子已通过审核', postId:post.id, createdAt:post.createdAt, read:false }
    const answer = { id:'msg-received', mine:false, read:false, body:'今天方便交流吗？', image:'', createdAt:post.createdAt }
    const sent = { ...answer, id:'msg-sent', mine:true, body:'' }
    const requests: string[] = []
    const actions: Record<string,unknown>[] = []
    const failures:string[]=[]
    page.on('pageerror', e=>failures.push(e.message))
    await page.route('**/api/v1/**', async route=>{
      const request = route.request()
      const url = new URL(request.url())
      const path = url.pathname
      const json = (data:unknown)=>route.fulfill({json:data})
      if (path.endsWith('/platform/cities')) return json({hotCities:[city],provinces:[],openCities:[city]})
      if (!path.includes('/circle/')) return json({items:[],total:0,hasMore:false})
      requests.push(url.search)
      expect(request.headers()['x-circle-identity']).toBe(pilot?'PILOT':'CUSTOMER')
      expect(request.headers().authorization).toBe('Bearer circle-local-test')
      if (request.method()==='POST') {
        actions.push(request.postDataJSON())
        if (path.endsWith('/save')) {
          expect(request.headers()['idempotency-key']).toMatch(/^[\da-f-]{36}$/)
          return json({post:{...post,id:'pending'}})
        }
        if (path.endsWith('/read')) return json({unread:0})
        if (path.endsWith('/send')) {
          expect(request.headers()['idempotency-key']).toMatch(/^[\da-f-]{36}$/)
          sent.body=request.postDataJSON().body
          return json({message:sent})
        }
        return json({ok:true})
      }
      if (path.endsWith('/feed')) return json({
        me,canPost:true,canChat:true,unread:2,categories,items:url.searchParams.get('scope') ? [] : [post],hasMore:false,
      })
      if (path.endsWith('/inbox')) return json({notes:[note],unread:2,hasMore:true,threadsHasMore:false,canChat:true,
        items:[{peer:person,last:answer,unread:1}]})
      if (path.endsWith('/chat')) return json({peer:person,items:sent.body?[answer,sent]:[answer],hasMore:false})
      if (path.endsWith('/post')) return json({canChat:true,post:url.searchParams.get('id')==='pending'
        ? {...post, author:me,id:'pending',status:'PENDING',mine:true} :post,comments:[],hasMore:false})
      if (path.endsWith('/profile')) return json(url.searchParams.has('userId')
        ? {canChat:true,profile:person,items:[post],hasMore:false}:{canChat:true,profile:me,items:[],hasMore:false})
      return json({items:[],hasMore:false})
    })
    const id = (name:string)=>page.getByTestId(name)
    const capture = async (name:string)=>{
      const size=page.viewportSize()!
      for(const width of [320,375,430]){
        await page.setViewportSize({width,height:width===320?720:844})
        expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true)
        await page.screenshot({path:info.outputPath(name+'-'+width+'.png')})
      }
      await page.setViewportSize(size)
    }
    await page.goto(origin+(pilot?'/#/pages/circle/index':'/#/pages/discover/index'))
    if (!pilot) await id('discover-channel-circle').click()
    await expect(id('circle-feed')).toContainText(post.title)
    if (pilot) await expect(page.locator('uni-tabbar')).toContainText('飞行圈')
    await capture('feed')
    await page.setViewportSize({width:320,height:720})
    await id('circle-TECH').click()
    await expect.poll(()=>requests.some(line=>line.includes('category=TECH'))).toBe(true)
    await id('fc-card-'+post.id).locator('.fc-content').click()
    await expect(id('circle-page-post')).toContainText(post.title)
    await id('circle-page-post').locator('[aria-label="点赞"]').click()
    await expect.poll(()=>actions.some(a=>a.action==='LIKE')).toBe(true)
    await capture('post')
    await id('circle-page-post').locator('.fc-person').click()
    await expect(id('circle-page-profile')).toContainText(person.bio)
    await capture('profile')
    await page.goto(origin+'/#/pages/circle/profile')
    await page.getByText('编辑资料',{exact:true}).last().click()
    const submit = page.getByText('保存资料',{exact:true}).last()
    await expect(submit).toHaveAttribute('disabled',/.*/)
    await page.getByText('确认公开以上圈内资料').last().click()
    await submit.click()
    await expect.poll(()=>actions.some(a=>a.publicConfirmed===true && a.version===1)).toBe(true)
    await page.goto(origin+'/#/pages/circle/edit')
    await id('fc-category-SHARE').click()
    await id('circle-page-edit').locator('input').first().fill('东营的第一场雪')
    await id('circle-page-edit').locator('textarea').fill('清早飞过河口，河面已经结冰了。')
    await expect(id('circle-page-edit')).toContainText('15/2000')
    await expect(page.getByText('已保存资料',{exact:true})).toBeHidden()
    await capture('edit')
    await id('fc-submit').click()
    await expect(id('circle-page-post')).toContainText('待审核')
    await page.goto(origin+'/#/pages/circle/inbox')
    await expect(id('circle-inbox-list')).toContainText(answer.body)
    await id('circle-inbox-list').getByText('通知',{exact:false}).first().click()
    await id('circle-read-loaded').click()
    await expect.poll(()=>actions.filter(a=>a.noteIds)).toEqual([{noteIds:[note.id]}])
    await id('circle-inbox-list').getByText('私信',{exact:false}).first().click()
    await id('circle-thread').filter({hasText:answer.body}).click()
    await expect.poll(()=>actions.filter(a=>a.messageIds)).toEqual([{messageIds:[answer.id]}])
    await expect(id('circle-page-chat')).toContainText(answer.body)
    await id('circle-page-chat').locator('input').last().fill('可以，欢迎交流')
    await expect(id('circle-page-chat').locator('.fc-main').last()).not.toHaveAttribute('disabled',/.*/)
    await id('circle-page-chat').locator('.fc-main').last().click()
    await expect(id('circle-page-chat')).toContainText('可以，欢迎交流')
    await expect(id('circle-page-chat').locator('.fc-bottom input')).toHaveValue('')
    await expect(page.getByText('已提交审核',{exact:true})).toBeHidden()
    await capture('chat')
    await page.getByText('交换联系方式',{exact:true}).last().click()
    const contact = id('circle-page-chat').locator('.fc-actions input')
    await expect(contact).toHaveValue('')
    await contact.fill('测试联系方式')
    await id('circle-page-chat').locator('.fc-actions').getByText('发送',{exact:true}).click()
    await page.getByText('取消',{exact:true}).last().click()
    expect(actions.some(a=>a.contactConfirmed)).toBe(false)
    await id('circle-page-chat').locator('.fc-actions').getByText('发送',{exact:true}).click()
    await page.locator('uni-modal').getByText('发送',{exact:true}).click()
    await expect.poll(()=>actions.filter(a=>a.contactConfirmed)).toEqual([
      {userId:person.userId,body:'测试联系方式',image:'',contactConfirmed:true},
    ])
    const other = await page.context().newPage()
    await other.route('**/*',route=>route.fulfill({contentType:'text/html',body:'<!doctype html>'}))
    await other.goto(origin + '/__circle_session_test__')
    await other.evaluate(key=>localStorage.setItem(key+'.accessToken','unrelated-session'),account)
    await expect(id('circle-page-chat')).toContainText('身份已切换')
    await expect(id('circle-page-chat').locator('.fc-bottom input')).toHaveCount(0)
    expect(failures).toEqual([])
  })
}

test('飞手与客户双向授权，证明确认前后、解除后的身份隔离', async ({page,baseURL},info) => {
  test.skip(!process.env.E2E_PILOT_URL, '请指定独立飞手测试地址')
  const pilotOrigin = testOrigin(process.env.E2E_PILOT_URL,5198)
  const worker = await page.context().newPage()
  const grantId = '0ff125ab-d5f9-4dbf-8acc-f29602d17324'
  let state: 'none'|'issued'|'accepted'|'active' = 'none'
  let outage = false
  const headerHistory: (string | undefined)[] = []
  for (const browser of [page, worker]) {
    const pilot = browser === worker
    await browser.addInitScript(key=>localStorage.setItem(key+'.accessToken','local-fixture'),pilot?'pilot':'inspection')
    await browser.route('**/api/v1/**', async route=>{
      const req = route.request()
      const url = new URL(req.url())
      const path = url.pathname
      const json = (data:unknown) => route.fulfill({json:data})
      if (path.endsWith('/platform/cities')) return json({hotCities:[city],provinces:[],openCities:[city]})
      if (!path.includes('/circle/')) return json({items:[],total:0,hasMore:false})
      expect(req.headers()['x-circle-identity']).toBe(pilot?'PILOT':'CUSTOMER')
      expect(req.url()).not.toContain(grantId)
      const grant = req.headers()['x-circle-grant']
      if (path.endsWith('/me') || path.endsWith('/link')) expect(grant).toBeUndefined()
      if (pilot && outage && path.endsWith('/me')) return route.fulfill({status:503,json:{code:'TEMPORARY'}})
      if (path.endsWith('/me')) return json({
        name:pilot?'飞手甲':'客户乙',isPilot:pilot,linked:state==='active',authorized:pilot&&state==='active',
        linkId:state==='active'?'association':undefined,grantId:pilot&&state==='active'?grantId:undefined,
        customerName:state==='active'?'客户乙':undefined,
        link:(state==='issued'&&pilot)||state==='accepted'?{id:'invitation',expiresAt:'2027-12-30T19:20:00+08:00',
          customerName:state==='accepted'?'客户乙':undefined}:undefined,
      })
      if (path.endsWith('/link')) {
        const payload=req.postDataJSON()
        if (payload.action==='CODE') {
          expect(pilot).toBe(true)
          state='issued'
          return json({ok:true,id:'invitation',code:'018234'})
        }
        if (payload.action==='ACCEPT') {
          expect(pilot).toBe(false)
          expect(payload.code).toBe('018234')
          state='accepted'
        } else if (payload.action==='CONFIRM') {
          expect(pilot).toBe(true)
          expect(payload.id).toBe('invitation')
          state='active'
        } else if (payload.action==='UNLINK') {
          expect(payload.id).toBe('association')
          state='none'
        }
        return json({ok:true})
      }
      if (path.endsWith('/feed')) {
        headerHistory.push(grant)
        if (grant && state!=='active') return route.fulfill({status:403,json:{code:'CIRCLE_GRANT_INVALID',message:'授权已过期'}})
        return json({me,canPost:true,canChat:true,unread:0,categories,items:[post],hasMore:false})
      }
      if (path.endsWith('/profile')) return json({profile: me,canLink:true,items:[],hasMore:false})
      return json({items:[],hasMore:false})
    })
  }
  await worker.goto(pilotOrigin+'/#/pages/circle/profile')
  await worker.getByTestId('circle-link-open').click()
  await worker.getByTestId('circle-issue').click()
  await expect(worker.getByTestId('circle-code')).toHaveText('018234')
  await page.goto(baseURL+'/#/pages/circle/link')
  await page.getByTestId('circle-link').locator('input').fill('018234')
  await page.getByTestId('circle-accept').click()
  await page.locator('.uni-modal__btn_primary').click()
  await expect(page.getByTestId('circle-link')).toContainText('已授权')
  await worker.locator('[aria-label="刷新"]').last().click()
  await expect(worker.getByTestId('circle-link')).toContainText('客户乙')
  expect(headerHistory.filter(Boolean)).toEqual([])
  await worker.screenshot({path:info.outputPath('await-confirm.png')})
  await worker.getByTestId('circle-confirm').click()
  await worker.locator('.uni-modal__btn_primary').click()
  await expect(worker.getByTestId('circle-feed')).toContainText('个人身份')
  await expect.poll(()=>headerHistory[headerHistory.length-1]).toBe(grantId)
  await worker.locator('[aria-label="发布飞行圈帖子"]').click()
  const editor = worker.getByTestId('circle-page-edit')
  await editor.locator('textarea').fill('个人草稿不应出现在工作身份')
  outage = true
  await expect(worker.getByTestId('circle-identity-check')).toContainText('暂时无法核验',{timeout:15000})
  await expect(editor).toBeHidden()
  outage = false
  await worker.getByText('重新核验',{exact:true}).click()
  await expect(editor.locator('textarea')).toHaveValue('个人草稿不应出现在工作身份')
  await page.locator('[aria-label="刷新"]').last().click()
  await page.getByTestId('circle-unlink').click()
  await page.locator('.uni-modal__btn_primary').click()
  await expect(page.getByTestId('circle-link')).toContainText('输入飞手端的关联码')
  await expect(editor).toHaveCount(0,{timeout:15000})
  await expect.poll(()=>headerHistory[headerHistory.length-1]).toBeUndefined()
  await expect(worker.getByTestId('circle-feed')).not.toContainText('个人身份')
})

for (const pilot of [false,true]) {
  test((pilot?'主飞手申请协调':'客户工作名片定向邀请与换人确认')+'仅使用原始登录身份', async({page,baseURL},info)=>{
    test.skip(pilot && !process.env.E2E_PILOT_URL,'请指定飞手联测地址')
    const origin=pilot?testOrigin(process.env.E2E_PILOT_URL,5198):baseURL!
    await page.addInitScript(key=>localStorage.setItem(key+'.accessToken','crew-session'),pilot?'pilot':'inspection')
    const id=(name:string)=>page.getByTestId(name)
    const change:Record<string,unknown>[]=[]
    const create:Record<string,unknown>[]=[]
    const row={
      id:'work-a',taskKind:'DEMAND',taskLabel:'后续未排期作业',demandId:'demand-a',rev:2,
      name:'河口航拍',company:'东营低空服务',city:'东营',scope:'沿河步道及码头',count:2,team:'',reason:'原飞手档期冲突',
      pilot:person,candidate:{...me,active:true},history:[{at:post.createdAt,text:'服务商已确认'}],
      status:pilot?'OK':'CHANGE',label:pilot?'已确认':'待你确认',canCoordinate:pilot,canRespond:!pilot,
    }
    const take=async(name:string)=>{
      for(const width of [320,375,430]){
        await page.setViewportSize({width,height:840})
        expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
        await page.screenshot({path:info.outputPath(name+'-'+width+'.png')})
      }
    }
    await page.route('**/api/v1/**', async route=>{
      const req=route.request(),url=new URL(req.url())
      const path=url.pathname
      const reply=(json:unknown)=>route.fulfill({json})
      if(path.endsWith('/platform/cities'))return reply({hotCities:[city],provinces:[],openCities:[city]})
      if(path.endsWith('/circle/post'))return reply({post:{...post,author:me,mine:true},comments:[],hasMore:false})
      if(path.endsWith('/circle/profile'))return reply({profile:person,invitable:true,items:[post],hasMore:false})
      if(!path.includes('/crew/'))return reply({items:[],hasMore:false})
      expect(req.headers()['x-circle-identity']).toBe(pilot?'PILOT':'CUSTOMER')
      expect(req.headers()['x-circle-grant']).toBeUndefined()
      if(path.endsWith('/options')) {
        if(url.searchParams.has('postId')){
          expect(url.searchParams.get('postId')).toBe(post.id)
          expect(url.searchParams.has('userId')).toBe(false)
          return reply({canInvite:false,post:{...post,title:'河道巡检',workTime:'工作日上午'}})
        }
        expect(url.searchParams.get('userId')).toBe(person.userId)
        return reply({canInvite:true,name:person.name,providerName:row.company})
      }
      if(req.method()==='POST'){
        expect(req.headers()['idempotency-key']).toMatch(/^[\da-f-]{36}$/)
        if(path.endsWith('/create')){
          create.push(req.postDataJSON())
          return reply({demandId:row.demandId})
        }
        change.push(req.postDataJSON())
        row.status=pilot?'REVIEW':'OK'
        row.label=pilot?'协调中':'已确认'
        row.canRespond=false
        row.canCoordinate=false
      }
      return reply({items:[row],hasMore:false,pendingCount:0})
    })
    if(!pilot){
      await page.goto(origin+'/#/pages/circle/profile?userId='+person.userId)
      await id('crew-invite').click()
      const request=id('crew-request')
      await expect(request).toContainText(row.company)
      await page.locator('[aria-label="增加作业人数"]').click()
      await request.locator('uni-picker').first().click()
      await page.locator('.uni-picker-toggle .uni-picker-action-confirm').click()
      await request.locator('input').first().fill('滨河公园')
      await request.locator('textarea').first().fill('沿河步道及码头')
      await request.locator('input').last().fill('502.60')
      await take('crew-request')
      await id('crew-create').click()
      await expect.poll(()=>create.length).toBe(1)
      expect(create[0]).toMatchObject({userId:person.userId,requested:2,demand:{
        type:'AERIAL',serviceMethod:'UAV_AERIAL',budgetMaxMinor:50260,address:'滨河公园',
        scope:'沿河步道及码头',cityCode:city.code,deliverables:['VIDEO_FOOTAGE','PHOTOS'],
      }})
      expect(create[0]).not.toHaveProperty('postId')
      await page.waitForURL(/demand\/quotes/)
      await page.goto(origin+'/#/pages/circle/post?id='+post.id)
      await id('crew-from-post').click()
      await expect(request).toContainText('从帖子发起需求')
      await expect(request).toContainText('作业人数将写入需求备注')
      await expect(request.locator('textarea').first()).toHaveValue('河道巡检')
      await expect(request.locator('textarea').last()).toHaveValue('工作日上午 · '+post.body)
      await request.locator('input').first().fill('滨河公园')
      await take('crew-public')
      await id('crew-create').click()
      await expect.poll(()=>create.length).toBe(2)
      expect(create[1]).toMatchObject({postId:post.id,requested:1,demand:{
        type:'INSPECTION',serviceMethod:'UAV',quoteScope:'MATCH',cityCode:city.code,
      }})
      expect(create[1]).not.toHaveProperty('userId')
      await page.waitForURL(/demand\/quotes/)
    }
    await page.goto(origin+'/#/pages/circle/work')
    await expect(id('crew-panel')).toContainText(row.company)
    await take('crew-work')
    await id(pilot?'crew-unavailable':'crew-accept').click()
    await page.locator('.uni-modal__btn_primary').click()
    await expect.poll(()=>change.length).toBe(1)
    expect(change[0]).toMatchObject({id:row.id,rev:2,action:pilot?'unavailable':'accept'})
    await expect(id('crew-panel')).toContainText(pilot?'协调中':'已确认')
  })
}
