<script setup lang="ts">
import { onUnmounted, ref, watch } from 'vue'
import {
  api, captureOwner, checkAuthorization, confirm, errorText, identityVersion, personal, pilot, say, send, stamp,
  switchIdentity, type Account, type LinkAction, type LinkResult,
} from './circle'

const props = defineProps<{ active: boolean }>()
const owner = captureOwner()
const account = ref<Account>()
const issued = ref<LinkResult>()
const input = ref('')
const busy = ref(false)
const error = ref('')
let seq = 0
let loading = false

async function load() {
  if (!props.active || busy.value || loading) return
  const current = ++seq
  loading = true
  try {
    const result = await api('me')
    if (seq !== current) return
    if (result.isPilot !== pilot) throw new Error('登录身份异常，请重新登录')
    checkAuthorization(result)
    if (issued.value?.id !== result.link?.id) issued.value = undefined
    account.value = result
    error.value = ''
  } catch (e) {
    if (current === seq) error.value = errorText(e)
  } finally {
    if (current === seq) loading = false
  }
}
watch(() => props.active, (active, _, cleanup) => {
  if (!active) {
    ++seq
    loading = false
    input.value = ''
    return
  }
  void load()
  const timer = setInterval(() => {
    // #ifdef H5
    if (document.hidden) return
    // #endif
    if (account.value && !error.value) void load()
  }, 5000)
  cleanup(() => clearInterval(timer))
}, { immediate: true })
onUnmounted(() => { ++seq })

async function run(action: LinkAction) {
  const state = account.value
  if (!state || busy.value || !props.active) return
  const version = identityVersion.value
  const current = ++seq
  loading = false
  busy.value = true
  error.value = ''
  try {
    const id = action === 'UNLINK' ? state.linkId : action === 'CODE' || action === 'ACCEPT' ? undefined : state.link?.id
    const code = action === 'ACCEPT' ? input.value.trim() : undefined
    if (action === 'ACCEPT' && !await confirm('授权本次登录？','飞手端确认后，本次工作会话可使用你的个人主页、帖子、关注和私信。请确认关联码来自自己的手机。','授权')) return
    if (action === 'CONFIRM' && !await confirm('确认使用个人身份？','切换至「' + state.link?.customerName + '」，未提交的内容将清除。请确认这是你本人的账号。','确认切换')) return
    if (action === 'UNLINK' && !await confirm('解除身份关联？','飞手端将切回独立的工作身份。已有帖子和私信仍属于各自账号。','解除')) return
    if (action === 'REJECT' && !await confirm('取消本次关联？','当前关联码和待确认的授权将立即作废。','取消关联')) return
    if (version !== identityVersion.value || current !== seq || !props.active) return
    owner()
    const result = await send('link', { action, code, id })
    if (current !== seq) return
    input.value = ''
    issued.value = action === 'CODE' ? result : undefined
    if (action === 'UNLINK' && personal.value) return switchIdentity()
    if (action === 'UNLINK') say('已解除关联')
    if (action === 'REJECT') say('已取消本次关联')
    busy.value = false
    await load()
    if (action === 'CONFIRM' && !error.value && props.active && account.value?.authorized && account.value.grantId) {
      switchIdentity(account.value.grantId)
    }
  } catch (e) {
    if (current === seq) error.value = errorText(e)
  } finally {
    busy.value = false
  }
}
async function chooseIdentity() {
  if (busy.value || !account.value) return
  const selected = personal.value
  const grant = account.value.grantId
  if (!selected && !grant) return
  const name = selected ? account.value.name : account.value.customerName
  const destination = selected ? '工作身份' : '个人身份'
  if (!await confirm('切换至' + destination + '？','将使用「' + (name || destination) + '」的主页、帖子和私信。未提交的内容将清除。','切换')) return
  try {
    owner()
    if (props.active && (selected || account.value?.grantId === grant)) switchIdentity(selected ? '' : grant)
  } catch (e) { error.value = errorText(e) }
}
defineExpose({ load })
</script>

<template>
  <view class="fc-panel" data-testid="circle-link">
    <template v-if="account">
      <view class="fc-line">
        <text class="fc-strong fc-cut">{{personal ? account.customerName : account.name}}</text>
        <text class="fc-kind fc-nowrap">{{pilot && !personal ? '独立工作身份' : '个人身份'}}</text>
      </view>
      <view class="fc-alert">关联后可在两端使用同一个个人主页、帖子和私信。工作身份的历史记录独立保留。飞手端重新登录后需再次授权。</view>
      <template v-if="pilot && account.authorized && account.grantId">
        <text class="fc-note">本次登录已获「{{account.customerName}}」授权。</text>
        <button class="fc-main fc-wide" data-testid="circle-switch" :disabled="busy" @click="chooseIdentity">{{personal?'切回工作身份':'使用个人身份'}}</button>
      </template>
      <template v-else-if="pilot">
        <text class="fc-label">在人人低空客户版输入关联码</text>
        <text class="fc-note">打开客户版，进入「发现 → 飞行圈 → 主页 → 身份关联」。请勿向他人转发关联码。</text>
        <view v-if="account.link" class="fc-code-box">
          <template v-if="account.link.customerName">
            <view class="fc-alert">客户版「{{account.link.customerName}}」已授权，请确认属于本人。</view>
            <button class="fc-main fc-wide" data-testid="circle-confirm" :disabled="busy" @click="run('CONFIRM')">确认使用个人身份</button>
          </template>
          <template v-else>
            <view v-if="issued?.code" class="fc-code" data-testid="circle-code">{{issued.code}}</view>
            <text v-else class="fc-note">关联码仅生成时展示一次，可重新生成。</text>
            <text class="fc-note">有效至 {{stamp(account.link.expiresAt)}}</text>
          </template>
        </view>
        <button v-if="!account.link?.customerName" data-testid="circle-issue" :class="account.link?'fc-link fc-wide':'fc-main fc-wide'" :disabled="busy" @click="run('CODE')">{{account.link?'重新生成关联码':'生成关联码'}}</button>
      </template>
      <view v-else-if="account.link" class="fc-alert">已授权，请返回飞手端确认。</view>
      <template v-else>
        <text class="fc-label">输入飞手端的关联码</text>
        <text class="fc-note">在人人低空飞手版「飞行圈 → 主页 → 身份关联」生成 6 位关联码，仅关联本人的飞手账号。</text>
        <input v-model="input" class="fc-input" type="text" inputmode="numeric" :disabled="busy" :maxlength="6" placeholder="6 位关联码"/>
        <button class="fc-main fc-wide" data-testid="circle-accept" :disabled="busy||!/^\d{6}$/.test(input)" @click="run('ACCEPT')">授权飞手端</button>
      </template>
      <button v-if="account.link" class="fc-link fc-wide" :disabled="busy" @click="run('REJECT')">取消本次关联</button>
      <view v-if="account.linked && account.linkId" class="fc-line fc-divider">
        <text class="fc-note">{{personal?'本次会话正在使用个人身份':pilot?'已关联个人账号':'已关联飞手账号'}}</text>
        <button class="fc-link" data-testid="circle-unlink" :disabled="busy" @click="run('UNLINK')">解除关联</button>
      </view>
    </template>
    <view v-else-if="!error" class="fc-empty">正在加载…</view>
    <view v-if="error" role="alert" class="fc-bad">
      <text>{{error}}</text>
      <button class="fc-link fc-wide" :disabled="busy" @click="load">重新加载</button>
    </view>
  </view>
</template>
<style scoped>
.fc-code-box{text-align:center}
.fc-code{font-size:34px;letter-spacing:8px;font-weight:730;color:var(--t);padding:20px 0 5px}
.fc .fc-wide,.fc .fc-input{margin-top:15px}
</style>
