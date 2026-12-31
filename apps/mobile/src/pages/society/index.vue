<script setup lang="ts">
import {computed,nextTick,ref,shallowRef,watch} from 'vue'
import {onPageScroll,onBackPress,onShow,onHide,onUnload,onReachBottom} from '@dcloudio/uni-app'
import AppPageHeader from '@/shared/ui/AppPageHeader.vue'
import LineIcon from '@/shared/ui/LineIcon.vue'
import {useCurrentCityStore} from '@/shared/city/state/current-city'
import {skyline,emblem} from './art'
import {loadDirectory,back,region,type Area,type Profile,type Entry} from './directory'

const store=useCurrentCityStore()
const items = shallowRef<Profile[]>([])
const places = shallowRef<Area[]>([])
const pending = ref(true), failed = ref(false), loadingMore = ref(false), retryMore = ref(false)
const term = ref(''), province = ref(''), city = ref(''), sheet = ref(false), selected = ref('')
const total = ref(0)
const areas = computed(() => [...new Set(places.value.map(s => s.province))])
const cities = computed(() => places.value.filter(s => s.province === selected.value && s.name).map(s => s.name))
const local = computed(() => places.value.find(s => s.code && s.code === store.currentCity?.code))
const activeArea = computed(() => city.value || province.value || '全国')
const results = computed(() => items.value.map(item => ({ item, hit: item.hit })))
let turn = 0, page = 0, showing = false
let scrollTop = 0, restore: { top: number; pages: number } | undefined
onPageScroll(event => { if (showing && !pending.value) scrollTop = event.scrollTop })
let timer: ReturnType<typeof setTimeout> | undefined

async function load(next: number) {
  clearTimeout(timer)
  const current = ++turn
  failed.value = false
  retryMore.value = false
  pending.value = next === 1
  loadingMore.value = next > 1
  const code = city.value && places.value.find(s => s.name === city.value && s.province === province.value)?.code
  try {
    const filters = {
      q: term.value.trim(), province: province.value, city: code || '', near: store.currentCity?.code || '',
    }
    const resume = next === 1 ? restore : undefined
    let data = await loadDirectory(filters, next)
    if (turn !== current) return
    const rows = new Map((next === 1 ? [] : items.value).map(s => [s.id, s]))
    data.items.forEach(s => rows.set(s.id, s))
    // Returning from a detail revalidates previously loaded pages without retaining private hits.
    while (resume && data.page < resume.pages && data.items.length && rows.size < data.total) {
      data = await loadDirectory(filters, data.page + 1)
      if (turn !== current) return
      data.items.forEach(s => rows.set(s.id, s))
    }
    page = data.page
    places.value = data.cities
    items.value = Array.from(rows.values())
    total.value = data.total
    if (resume) {
      restore = undefined
      pending.value = false
      await nextTick()
      if (turn === current) uni.pageScrollTo({ scrollTop: resume.top, duration: 0 })
    }
  } catch {
    if (turn !== current) return
    failed.value = next === 1
    retryMore.value = next > 1
  } finally {
    if (turn === current) pending.value = loadingMore.value = false
  }
}
function read() { void load(1) }
function more() {
  if (showing && !pending.value && !loadingMore.value && items.value.length < total.value) void load(page + 1)
}
function hide() {
  if (showing && !pending.value) restore = { top: scrollTop, pages: page }
  showing = false
  clearTimeout(timer)
  turn++
  items.value = []
  pending.value = true
}
watch([term, province, city, () => store.currentCity?.code], () => {
  if (!showing) return
  restore = undefined
  turn++
  pending.value = true
  clearTimeout(timer)
  timer = setTimeout(read, 230)
})
onShow(() => { showing = true; read() })
onHide(hide)
onUnload(hide)
onReachBottom(more)
function choose(origin='',place=''){
  province.value=origin;city.value=place;sheet.value=false
}
function open(s:Profile,hit?:Entry){
  uni.navigateTo({url:'/pages/society/detail?id='+s.id+(hit?'&member='+hit.id:'')})
}
function filterArea(){
  uni.hideKeyboard()
  selected.value=areas.value.includes(province.value)?province.value:areas.value[0]||''
  sheet.value=true
}
onBackPress(()=>{if(sheet.value){sheet.value=false;return true}return false})
</script>

<template>
 <view class="directory">
  <AppPageHeader title="会员服务" test-id="societies" plain centered @back="back" />
  <view class="mast">
   <image class="skyline" :src="skyline" mode="scaleToFill" aria-hidden="true"/>
   <view class="copy">
    <text class="headline">全国学会名录</text>
    <text class="sub">学会简介与会员公示</text>
   </view>
  </view>
  <view class="bar">
   <button class="area" @click="filterArea" data-testid="soc-area" :disabled="!areas.length">
     <text>{{activeArea}}</text><LineIcon name="chevronDown" :size="15" color="#42516b"/>
   </button>
   <view class="search">
    <LineIcon name="search" :size="17" color="#77859a" />
    <input v-model="term" type="text" placeholder="搜索学会、单位或姓名" placeholder-style="color:#7b899e" confirm-type="search" :maxlength="60" data-testid="soc-query" />
    <button v-if="term" aria-label="清空搜索" class="erase" @click="term=''"><LineIcon name="close" :size="17" color="#627087"/></button>
   </view>
  </view>
  <view v-if="pending" class="notice">正在加载学会名录…</view>
  <view v-else-if="failed" class="notice">学会名录加载失败<button class="again" @click="read">重新加载</button></view>
  <template v-else>
   <view class="caption">
    <view class="title">{{term.trim()?'搜索结果':province?'地区学会':'全部学会'}}<text class="total">{{total}}</text></view>
    <button v-if="province||term" class="clear" @click="term='';choose()">清除筛选</button>
    <view v-else-if="local" class="priority"><LineIcon name="pin" :size="14" color="#728198"/>{{local.name}}优先</view>
   </view>
   <view v-if="!results.length" class="notice">
     <text>{{areas.length?'未找到匹配的学会或会员':'暂无公示的学会'}}</text>
     <text v-if="areas.length" class="hint">试试其他关键词或地区</text>
   </view>
   <view v-else class="registry">
    <button v-for="{item,hit} in results" :key="item.id" class="record" @click="open(item,hit)">
     <image :src="item.logo||emblem(item.name)" mode="aspectFit" class="logo"/>
     <view class="brief">
      <text class="name">{{item.name}}</text>
      <view class="info">
       <text>{{region(item)}}</text><text class="scope">{{item.city?'市级':'省级'}}</text>
      </view>
      <text v-if="hit" class="match">{{hit.role||hit.kind}} · {{hit.name}}</text>
     </view>
     <LineIcon name="chevronRight" :size="18" color="#99a8ba"/>
    </button>
   </view>
   <view v-if="loadingMore" class="hint">正在加载…</view>
   <button v-else-if="retryMore" class="again" @click="more">加载失败，点击重试</button>
   <button v-else-if="items.length < total" class="again" @click="more">加载更多</button>
  </template>
  <view v-if="sheet" class="shade" @click="sheet=false" @touchmove.prevent>
   <view class="picker" role="dialog" aria-label="选择地区" @click.stop>
    <view class="heading"><button aria-label="关闭" @click="sheet=false"><LineIcon name="close" :size="22"/></button>选择地区</view>
    <button class="entire" :class="{chosen:!province}" @click="choose()">全国<LineIcon v-if="!province" name="check" :size="17" color="#f45b08"/></button>
    <view class="pair">
     <scroll-view class="provinces" scroll-y>
      <button v-for="n in areas" :key="n" :class="{picked:n===selected}" @click="selected=n">{{n}}</button>
     </scroll-view>
     <scroll-view class="cities" scroll-y>
      <button :class="{chosen:selected===province&&!city}" @click="choose(selected)">{{selected}}全部</button>
      <button v-for="v in cities" :key="v" :class="{chosen:selected===province&&v===city}" @click="choose(selected,v)">{{v}}</button>
     </scroll-view>
    </view>
   </view>
  </view>
 </view>
</template>

<style scoped>
.directory{background:#f4f7fb;color:#132641;min-height:100vh;padding-bottom:24px;box-sizing:border-box}
button{padding:0;margin:0;border:0;line-height:1.45;border-radius:0;background:transparent;color:inherit;font-size:inherit;text-align:left;font-family:inherit}
button::after{border:0}button:active{opacity:.68}
.mast{height:clamp(111px,31.25vw,154px);position:relative;overflow:hidden;background:#e3f1ff}
.skyline{position:absolute;inset:0;width:100%;height:100%}
.copy{position:absolute;left:5.5%;top:17%;display:flex;flex-direction:column;gap:4px}
.headline{font-size:clamp(21px,5.8vw,27px);font-weight:750;color:#103661;letter-spacing:.7px;line-height:1.4}
.sub{color:#42618a;font-size:13px;letter-spacing:.5px}
.bar,.area,.search,.caption,.priority,.record,.info,.erase,.heading,.entire,.pair{display:flex;align-items:center}
.bar{height:46px;padding:0 8px 0 15px;margin:-30px 16px 0;background:#fff;border-radius:12px;box-shadow:0 3px 12px #143f7610;position:relative}
.area{gap:6px;max-width:33%;font-size:14px;font-weight:600;height:100%;flex:none;padding-right:10px}
.area text{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.search{border-left:1px solid #e0e6ef;flex:1;min-width:0;gap:7px;padding-left:12px;height:19px}
.search input{flex:1;min-width:0;font-size:14px;height:40px;color:#1d3046}
.erase{height:42px;width:25px;justify-content:center}
.caption{justify-content:space-between;padding:19px 19px 11px}
.title{font-size:17px;font-weight:700;display:flex;align-items:baseline}
.total{font-size:14px;font-weight:500;color:#6c7d95;margin-left:6px}
.priority,.clear{gap:3px;font-size:12px;color:#66768c}
.clear{color:#cd4b00;line-height:26px}
.registry{background:#fff;margin:0 14px;padding:0 14px;border-radius:16px}
.record{width:100%;padding:17px 0;gap:12px;border-bottom:1px solid #eef1f5}
.record:last-child{border-bottom:none}
.logo{width:48px;height:48px;border-radius:50%;flex:none}
.brief{flex:1;min-width:0;display:flex;flex-direction:column;gap:6px}
.name{font-weight:650;font-size:16px;line-height:1.5;overflow-wrap:anywhere;color:#142137}
.info{font-size:12px;color:#64748b;gap:10px}
.scope{border-left:1px solid #d4dce5;line-height:13px;padding-left:10px}
.match{font-size:13px;line-height:1.5;color:#be4600;overflow-wrap:anywhere}
.notice,.hint{display:block;text-align:center;color:#717f95;font-size:14px}
.notice{padding:66px 0}.hint{font-size:13px;margin-top:8px}
.again{padding:10px 14px;color:#cc4a00;margin:8px auto;width:fit-content}
.shade{position:fixed;z-index:40;inset:0;background:#0a183b66;display:flex;align-items:flex-end}
.picker{width:100%;background:#fff;border-radius:20px 20px 0 0;overflow:hidden;padding-bottom:env(safe-area-inset-bottom)}
.heading{height:56px;position:relative;justify-content:center;font-weight:700;font-size:17px}
.heading button{position:absolute;right:6px;top:6px;width:44px;height:44px;text-align:center;display:flex;align-items:center;justify-content:center}
.entire,.pair button{min-height:48px;width:100%;justify-content:space-between;line-height:1.45;padding:10px 21px;font-size:15px}
.entire{border-bottom:1px solid #eef1f5}
.pair{align-items:stretch}.pair scroll-view{height:36vh;min-height:166px;max-height:360px}
.pair .provinces{width:40%;background:#f5f7fa}
.pair .cities{flex:1;min-width:0}
.picked,.chosen{color:#d74d00;font-weight:600;background:#fff}
@media(max-width:350px){.area{max-width:29%;padding-right:6px}.search{padding-left:8px;gap:4px}.search input{font-size:13px}.record{gap:8px}.name{font-size:15px}.logo{width:42px;height:42px}}
</style>
