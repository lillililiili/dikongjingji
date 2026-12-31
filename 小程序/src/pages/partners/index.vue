<script setup lang="ts">
import { onLoad, onShow } from '@dcloudio/uni-app'
import { ref } from 'vue'
import { preview, circle, hint, syncPreviewAccount } from '@/features/circle/preview'
import LineIcon from '@/shared/ui/LineIcon.vue'

const titles = { index: '合作中心', city: '城市合伙人', business: '商务合作', join: '机构入驻', mine: '我的申请', form: '提交合作申请' }
type Page = keyof typeof titles
const page = ref<Page>('index')
const options = [
  { page: 'join', name: '机构入驻', icon: 'store', note: '开店卖设备或提供专业服务' },
  { page: 'business', name: '商务合作', icon: 'flag', note: '品牌推广、渠道及培训机构合作' },
] as const
const directions = [
  ['品牌推广', '新品发布、设备展示及联合推广'],
  ['渠道合作', '项目资源对接、渠道互荐及市场拓展'],
  ['培训合作', '飞行实训、课程共建及招生合作'],
]
const direction = ref('')
const area = ref('')
const topic = ref('')
const contact = ref('')
const phone = ref('')
const consent = ref(false)
const supplement = ref('')
const showSupplement = ref(false)
function supplementApplication() { hint('补充资料暂无接口') }
onLoad(query => {
  if (!preview) return uni.switchTab({ url: '/pages/mine/index' })
  const key = query?.view as Page
  if (Object.prototype.hasOwnProperty.call(titles, key)) page.value = key
  const index = Number(query?.type)
  direction.value = directions[index]?.[0] || titles.city
  uni.setNavigationBarTitle({ title: titles[page.value] })
})
onShow(syncPreviewAccount)
function go(view: Page, type = -1) {
  uni.navigateTo({ url: '/pages/partners/index?view=' + view + '&type=' + type })
}
function region(event: { detail: { value: string[] } }) { area.value = event.detail.value.join(' · ') }
function save() {
  if (!consent.value) return hint('请先同意平台联系您')
  hint('合作申请暂无接口')
}
</script>
<template>
  <view v-if="preview" class="coop">
    <view class="tools">
      <text>界面预览 · 不会提交审核</text>
      <button v-if="page !== 'mine'" class="action link" @tap="go('mine')">我的申请 ›</button>
    </view>
    <template v-if="page === 'index'">
      <view class="hero">
        <text class="sub">城市招募</text>
        <view class="headline">城市合伙人</view>
        <view>与本地团队一起拓展低空服务</view>
        <button class="action cta" @tap="go('city')">了解并申请 →</button>
      </view>
      <view v-for="item in options" :key="item.page" class="section row" @tap="go(item.page)">
        <view class="icon"><LineIcon :name="item.icon" color="#e75a00" :size="23" /></view>
        <view class="grow"><view class="heading">{{ item.name }}</view><view class="note">{{ item.note }}</view></view>
        <LineIcon name="chevronRight" color="#a4abb5" :size="17" />
      </view>
      <view class="section">
        <view class="heading">合作流程</view>
        <view class="step first">提交合作意向</view>
        <view class="step">平台沟通与资源匹配</view>
        <view class="step">双方确认合作方案</view>
        <view class="note">城市合伙与商务合作进度可在“我的申请”查看。机构入驻由工作台单独审核。</view>
      </view>
    </template>
    <template v-else-if="page === 'city'">
      <view class="hero"><view class="heading">在你的城市开展低空服务</view>
        <view>对接本地无人机作业需求、培训机构和设备资源。</view></view>
      <view class="section">
        <view class="heading">合作权益</view>
        <view>双方确认合作后，可按约定参与本地项目对接、联合活动及城市推广。具体权益以双方协议为准。</view>
        <view class="heading space">申请条件</view>
        <view>熟悉当地市场，有行业或团队资源，能持续对接需求、跟进服务并维护合作关系。</view>
        <view class="note space">提交意向不会自动开通城市或授予接单权限。</view>
        <button class="action primary" @tap="go('form')">申请城市合伙人</button>
      </view>
    </template>
    <view v-else-if="page === 'business'" class="section">
      <view class="heading">选择合作方向</view>
      <view v-for="(item, i) in directions" :key="item[0]" class="row choice" @tap="go('form', i)">
        <view class="grow"><view>{{ item[0] }}</view><view class="note">{{ item[1] }}</view></view>
        <LineIcon name="chevronRight" :size="16" />
      </view>
    </view>
    <template v-else-if="page === 'join'">
      <view class="section">
        <view class="heading">商家</view>销售或出租设备、配件，提供线上课程。
        <view class="heading space">服务商</view>承接巡检、航拍、测绘及设备维护等服务。
      </view>
      <view class="section">
        <view class="heading">如何申请</view>
        <view class="step first">在汇智地空工作台注册机构账号</view>
        <view class="step">选择经营身份并提交对应资质</view>
        <view class="step">在工作台查看审核进度</view>
        <view class="note">同一家机构可申请多种身份。预览期间不跳转机构工作台。</view>
      </view>
    </template>
    <view v-else-if="page === 'form'" class="section">
      <view class="heading">{{ direction }}</view>
      <view class="note">请使用示例资料，联系人与号码不会写入预览记录。</view>
      <picker mode="region" @change="region"><view class="field">{{ area || '选择合作地区' }}</view></picker>
      <input v-model="contact" class="field" placeholder="联系人称呼" :maxlength="24" />
      <input v-model="phone" class="field" placeholder="示例手机号" type="number" :maxlength="11" />
      <textarea v-model="topic" class="field details" placeholder="介绍已有资源与合作意向" :maxlength="300" />
      <button class="action consent" role="checkbox" :aria-checked="consent" @tap="consent = !consent">
        <text class="check" :class="{ checked: consent }">{{ consent ? '✓' : '' }}</text>
        同意平台就本次申请联系我
      </button>
      <button class="action primary" @tap="save">提交合作申请</button>
    </view>
    <template v-else>
      <view v-if="!circle.applications.length" class="section">
        <view class="heading">暂无合作申请</view>
        <view class="note">申请记录与审核进度暂未接入。</view>
      </view>
      <view v-for="(item, i) in circle.applications" :key="i" class="section">
        <view class="heading">{{ item.direction }} <text class="link">预览记录</text></view>
        <view class="note">{{ item.area }}</view>
        <view>{{ item.topic }}</view>
      </view>
      <view class="section">
        <button class="action link" @tap="showSupplement = !showSupplement">{{ showSupplement ? '收起' : '补充资料' }}</button>
        <template v-if="showSupplement">
          <text class="note">仅预览补充表单，不会保存或上传资料。</text>
          <textarea v-model="supplement" class="field details" :maxlength="500" placeholder="请填写补充内容" />
          <button class="action link" @tap="supplementApplication">＋ 添加附件</button>
          <button class="action primary" @tap="supplementApplication">提交补充资料</button>
        </template>
      </view>
    </template>
  </view>
</template>
<style scoped>
.coop { background: #f5f6f8; min-height: 100vh; padding: 0 15px calc(40px + env(safe-area-inset-bottom)); box-sizing: border-box; font-size: 14px; color: #272d35; line-height: 1.65; overflow-wrap: anywhere; }
.tools,.row,.icon { display: flex; align-items: center; gap: 12px; }
.tools { justify-content: space-between; min-height: 44px; color: #727f8e; font-size: 12px; }
.action { margin: 0; background: transparent; padding: 0; font-size: 14px; line-height: 1.6; }
.action::after { border: 0; }
.link { color: #ab4700; font-size: 14px; }
.hero { background: linear-gradient(120deg,#26292e,#46332c 80%,#68422a); color: white; padding: 22px; border-radius: 18px; }
.headline { font-size: 26px; font-weight: 750; margin-top: 6px; }
.sub { color: #ffc395; letter-spacing: 3px; }
.cta { background: #e75a00; color: white; border-radius: 18px; padding: 7px 15px; margin-top: 20px; display: inline-block; }
.section { padding: 18px; border-radius: 16px; background: white; margin-bottom: 12px; }
.hero { margin-bottom: 12px; }
.heading { font-weight: 650; font-size: 17px; margin-bottom: 4px; }
.note { color: #6d7987; font-size: 13px; }
.grow { flex: 1; min-width: 0; }
.icon { width: 42px; height: 42px; border-radius: 14px; background: #fff2e8; justify-content: center; }
.step { border-left: 2px solid #dee3e9; padding-left: 12px; margin: 14px 0; }
.first { border-color: #f60; }
.space { margin-top: 18px; }
.choice { padding: 18px 0; border-bottom: 1px solid #f0f1f2; font-weight: 550; }
.field { width: 100%; height: 46px; padding: 11px; margin-top: 12px; background: #f6f7f9; border-radius: 10px; box-sizing: border-box; }
.details { height: 108px; }
.primary { background: #fa6700; border-radius: 25px; color: white; min-height: 46px; margin-top: 22px; font-weight: 600; width: 100%; }
.consent { display:flex; align-items:center; gap:8px; min-height:44px; text-align:left }
.check { display:inline-flex; justify-content:center; align-items:center; width:17px; height:17px; border:1px solid #b2b7bf; border-radius:5px }
.checked { background:#e75a00; color:white; border-color:#e75a00 }
</style>
