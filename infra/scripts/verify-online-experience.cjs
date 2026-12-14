// Run against the disposable batch-two stack. All writes use a new project and keep its audit history.
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { resolve } = require('node:path')
const { createRequire } = require('node:module')
const { chromium } = createRequire(resolve(__dirname,'../../apps/mobile/package.json'))('@playwright/test')
function loopbackOrigin(key, defaultPort) {
  const url = new URL(process.env[key] || 'http://127.0.0.1:'+defaultPort)
  assert.ok(['http:', 'https:'].includes(url.protocol) && ['127.0.0.1','localhost','[::1]'].includes(url.hostname)
    && !url.username && !url.password && url.pathname === '/' && !url.search && !url.hash,
    key+' must be the origin of a disposable local service')
  return url.origin
}
const admin = loopbackOrigin('EXPERIENCE_ADMIN_ORIGIN', '17439')
const h5 = loopbackOrigin('EXPERIENCE_H5_ORIGIN', '5189')
const api = loopbackOrigin('EXPERIENCE_API_ORIGIN', '18429')
const city = process.env.EXPERIENCE_TEST_CITY || '370500'
assert.match(city, /^\d{6}$/)
const pw = process.env.DEV_OPERATOR_PASSWORD
assert.ok(pw && process.env.EXPERIENCE_ALLOW_CLONE_WRITES === 'true', 'Require an operator credential and explicit disposable-stack writes')
const title = '验收录播 '+randomUUID().slice(0,8)
const mp4 = resolve(__dirname,'../../apps/mobile/src/static/videos/preview/aerial-yellow-river.mp4')
const picture = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jOZkAAAAASUVORK5CYII=','base64')
async function publicJson(path) {
  const response = await fetch(api+path, {redirect:'error'})
  assert.equal(response.status,200,'Public API '+path)
  return response.json()
}
const related = productId => publicJson('/api/v1/experience/product-experiences?cityCode='+city+'&productId='+productId)
async function run() {
  const catalog = await publicJson('/api/v1/mall/products?cityCode='+city+'&page=1&size=20')
  let product
  for (const item of catalog.items) {
    if ((await related(item.productId)).experiences.length < 10) { product=item; break }
  }
  assert.ok(product, 'The isolated city needs a public product with room for another demo')
  const browser = await chromium.launch({headless:true,channel:process.env.PLAYWRIGHT_CHANNEL||'chrome'})
  try {
    const page = await browser.newPage({viewport:{width:1280,height:850}})
    page.setDefaultTimeout(16000)
    await page.goto(admin+'/login')
    await page.locator('input[autocomplete="username"]').fill(process.env.EXPERIENCE_OPERATOR_USERNAME || 'dev-operator')
    await page.locator('input[autocomplete="current-password"]').fill(pw)
    await page.locator('button[type="submit"]').click()
    await page.waitForURL(url=>url.pathname!=='/login')
    await page.goto(admin+'/venues')
    await page.getByRole('button',{name:'线上体验项目',exact:true}).click()
    await page.getByRole('button',{name:'新建项目',exact:true}).click()
    const dialog=page.getByRole('dialog')
    const field=label=>dialog.locator('.el-form-item').filter({has:page.locator('.el-form-item__label',{hasText:label})})
    await field('项目标题').locator('input').fill(title)
    await field('项目类型').locator('.el-select').click()
    await page.getByRole('option',{name:'录播演示',exact:true}).click()
    await field('介绍').locator('textarea').fill('浏览器验收录播媒体播放与撤回。')
    const selector=field('展示演示的商品').locator('.el-select')
    await selector.click()
    const keyword=Array.from(product.name).slice(0,60).join('')
    const choicesResponse=page.waitForResponse(r=>{
      const url=new URL(r.url())
      return url.pathname.endsWith('/experience-items/choices/PRODUCT') && url.searchParams.get('keyword')===keyword
    })
    await selector.locator('input').fill(keyword)
    const choices=await (await choicesResponse).json()
    const withSameName=choices.filter(choice=>choice.name===product.name)
    const index=withSameName.findIndex(choice=>choice.id===product.productId)
    assert.ok(index>=0, 'The same public product must be selectable in the workbench')
    await page.getByRole('option',{name:product.name,exact:true}).nth(index).click()
    async function upload(label,payload) {
      const pending=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname.endsWith('/ops/media'))
      await field(label).locator('input[type=file]').setInputFiles(payload)
      const uploaded=await pending; assert.equal(uploaded.status(),201)
      return uploaded.json()
    }
    await upload('封面',{name:'cover.png',mimeType:'image/png',buffer:picture})
    const media=await upload('录播视频',mp4)
    const publicVideo='/api/v1/dev-media/ops/videos/'+media.fileName
    const mediaStatus=async()=> (await fetch(api+publicVideo,{headers:{Range:'bytes=0-31'}})).status
    assert.equal(await mediaStatus(),404,'Draft recording must be private')
    async function submit(label) {
      await dialog.getByRole('button',{name:label,exact:true}).click()
      const pending=page.waitForResponse(r=>r.request().method()==='PUT'&&new URL(r.url()).pathname.includes('/ops/experience-items/'))
      await page.locator('.el-message-box__btns').getByRole('button',{name:'确认',exact:true}).click()
      const response=await pending
      assert.equal(response.status(),200,await response.text())
      return response.json()
    }
    const draft=await submit('保存草稿')
    assert.equal(draft.productId,product.productId)
    const live=await submit('发布')
    assert.equal(draft.id,live.id)
    assert.equal(await mediaStatus(),206,'Public recording permits browser byte ranges')
    const experiences=(await related(product.productId)).experiences
    assert.ok(experiences.some(item=>item.experienceId===live.id),'Published demo must appear on the product')
    const app=await browser.newPage({viewport:{width:390,height:844}})
    await app.goto(h5+'/#/pages/mall/product?cityCode='+city+'&productId='+product.productId)
    await app.getByTestId('product-try-first-RECORDED_DEMO').click()
    if (experiences.length>1) await app.getByTestId('experience-pick-'+live.id).click()
    await app.waitForURL(url=>url.hash.includes('/pages/experience/recorded')&&url.hash.includes(live.id))
    await app.getByTestId('recorded-page').getByText(title,{exact:true}).waitFor()
    const video=app.locator('video')
    await video.waitFor()
    const playback=await video.evaluate(async el=>{
      el.muted=true
      await el.play()
      await new Promise((resolve,reject)=>{
        if(el.currentTime>0.01) return resolve()
        const timeout=setTimeout(()=>reject(new Error('Playback clock stayed at zero')),7000)
        el.addEventListener('timeupdate',()=>{clearTimeout(timeout);resolve()},{once:true})
      })
      return {duration:el.duration, played:el.currentTime}
    })
    assert.ok(playback.duration>0 && playback.played>0,'Browser decoded the uploaded MP4')
    const offline=await submit('下架')
    assert.equal(offline.status,'OFFLINE')
    assert.ok(!(await related(product.productId)).experiences.some(item=>item.experienceId===live.id),
      'Withdrawn demo must disappear from the product')
    assert.equal(await mediaStatus(),404,'Withdrawn recording must be private')
    await app.reload()
    await app.getByText('该录播项目暂不可用',{exact:true}).waitFor()
    console.log('后台选定商品「'+product.name+'」并发布录播，客户从商品详情进入播放器，视频时长 '+playback.duration.toFixed(2)+' 秒，实播进度 '+playback.played.toFixed(2)+' 秒；下架后商品关联消失，旧链接提示不可用，视频返回 404。项目 '+live.id)
  } finally { await browser.close() }
}
run().catch(error=>{console.error(error);process.exitCode=1})
