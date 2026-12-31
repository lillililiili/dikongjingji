<script setup lang="ts">
import { nextTick, onUnmounted, ref, watch } from 'vue'
import LineIcon from '../../shared/ui/LineIcon.vue'
import { api, captureOwner, confirm, errorText, ink, report, send, stamp, submission, type Message, type Profile } from './circle'
import { useMedia } from './circle-media'

const props = defineProps<{ userId: string; active: boolean }>()
const emit = defineEmits<{ peer: [Profile | undefined] }>()
const owner = captureOwner()
const messages = ref<Message[]>([])
const { media, chooseMedia, photo, failures, retryMedia } = useMedia()
const contact = ref(false)
const address = ref('')
const draft = ref('')
const image = ref('')
const busy = ref(false)
const error = ref('')
const pending = ref(true)
const more = ref(false)
const loading = ref(false)
const sendMessage = submission('send')
let seq = 0
let page = 1

function isVisible() {
  // #ifdef H5
  if (typeof document !== 'undefined' && document.hidden) return false
  // #endif
  return props.active
}

async function toBottom() {
  await nextTick()
  uni.pageScrollTo({ scrollTop: 9999999, duration: 0 })
}

async function load(older = false, afterSend = false) {
  if (!props.active || loading.value || (older && !more.value)) return
  const current = ++seq
  const target = older ? page + 1 : 1
  loading.value = true
  try {
    const result = await api('chat', { userId: props.userId }, target)
    if (seq !== current || !props.active) return
    emit('peer', result.peer)
    const first = !messages.value.length
    const latest = new Set(result.items.map(m => m.id))
    const existing = messages.value.filter(m => !latest.has(m.id))
    if (older) {
      messages.value = [...result.items, ...existing]
      page = target
    } else {
      // Keep earlier pages visible when the newest messages overlap our last refresh.
      const overlap = existing.length < messages.value.length
      messages.value = overlap ? [...existing, ...result.items] : result.items
      if (!overlap) page = 1
    }
    if (older || page === 1) more.value = result.hasMore
    pending.value = false
    if (!older && (first || afterSend)) await toBottom()
    if (current !== seq || !isVisible()) return
    const messageIds = result.items.filter(m => !m.mine && !m.read).map(m => m.id)
    if (messageIds.length) {
      owner()
      await send('read', { messageIds })
      if (seq !== current) return
      for (const m of messages.value) if (messageIds.includes(m.id)) m.read = true
    }
    error.value = ''
  } catch (e) {
    if (seq !== current) return
    const status = (e as {status?: number})?.status || 0
    error.value = status === 404 ? '暂时无法与对方私信' : errorText(e)
    if ([401, 403, 404].includes(status)) {
      messages.value = []
      emit('peer', undefined)
      draft.value = address.value = image.value = ''
      retryMedia()
      pending.value = true
    }
  } finally {
    if (current === seq) {
      loading.value = false
      if (!error.value) pending.value = false
    }
  }
}

watch(() => props.active, (active, _, cleanup) => {
  if (!active) {
    ++seq
    loading.value = false
    pending.value = true
    contact.value = false
    address.value = ''
    return
  }
  void load()
  const handle = setInterval(() => {
    if (isVisible() && !busy.value && !pending.value && !error.value) void load()
  }, 8000)
  cleanup(() => clearInterval(handle))
}, { immediate: true })
onUnmounted(() => { ++seq })
defineExpose({ load })

async function selectImage() {
  if (busy.value) return
  busy.value = true
  try {
    image.value = (await chooseMedia(false, 1, true))[0] || image.value
  } catch (e) { error.value = errorText(e) } finally { busy.value = false }
}
async function submit(exchange = false) {
  const body = (exchange ? address.value : draft.value).trim()
  const current = seq
  const attachment = exchange ? '' : image.value
  if (busy.value || loading.value || (!body && !attachment)) return
  busy.value = true
  try {
    if (exchange && !await confirm('发送联系方式？', '此内容将以文字私信发送给对方，请确认收信人和内容。', '发送')) return
    if (!props.active || current !== seq) return
    owner()
    const result = await sendMessage({ userId: props.userId, body, image: attachment, contactConfirmed: exchange })
    if (!messages.value.some(m => m.id === result.message.id)) messages.value.push(result.message)
    if (exchange) {
      address.value = ''
      contact.value = false
    } else {
      draft.value = ''
      image.value = ''
    }
    error.value = ''
    await load(false, true)
  } catch (e) {
    error.value = errorText(e)
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <view v-if="pending" class="fc-empty">
    <text>{{error || '正在加载私信…'}}</text>
    <button v-if="error" class="fc-link" @click="load()">重新加载</button>
  </view>
  <view v-else class="fc-thread">
    <view class="fc-actions">
      <button class="fc-link" @click="contact=!contact">
        <LineIcon name="phone" :color="ink" :size="16"/>交换联系方式
      </button>
      <view v-if="contact">
        <text class="fc-note">只发送自己愿意分享的联系方式。对方可自行决定是否回复。</text>
        <view class="fc-row">
          <input v-model="address" class="fc-input fc-flex" :maxlength="100" placeholder="输入电话或微信等"/>
          <button class="fc-link" :disabled="!address.trim()||busy||loading" @click="submit(true)">发送</button>
        </view>
      </view>
    </view>
    <view class="fc-sm fc-reminder">私信仅作沟通，作业安排以正式订单为准。</view>
    <button v-if="more" class="fc-link fc-wide" :disabled="loading" @click="load(true)">查看更早的消息</button>
    <view v-for="m in messages" :key="m.id" class="fc-message" :class="{'fc-self':m.mine}">
      <view class="fc-sm">{{stamp(m.createdAt)}}{{m.mine?(m.read?'　已读':'　已发送'):''}}</view>
      <view class="fc-line">
        <view class="fc-bubble">
          <image v-if="m.image" :src="media(m.image,true)" class="fc-attachment" mode="widthFix" @click="photo(m.image)"/>
          <text v-if="m.body">{{m.body}}</text>
        </view>
        <button v-if="!m.mine" class="fc-sm" aria-label="举报私信" @click="report({messageId:m.id})">
          <LineIcon name="more" :size="17" color="#617282"/>
        </button>
      </view>
    </view>
    <button v-if="failures" class="fc-bad" @click="retryMedia">图片未加载，点击重试</button>
    <view class="fc-bottom">
      <button v-if="error" class="fc-bad" @click="load()">{{error}}　刷新会话</button>
      <view v-if="image" class="fc-row">
        <image style="width:54px;height:54px" :src="media(image,true)" mode="aspectFill" @click="photo(image)"/>
        <button :disabled="busy" @click="image=''">移除图片</button>
      </view>
      <view class="fc-row">
        <button aria-label="发送图片" :disabled="busy" @click="selectImage"><LineIcon name="image" :color="ink"/></button>
        <input v-model="draft" class="fc-flex fc-input" :disabled="busy" :maxlength="1000" placeholder="发送私信…" confirm-type="send" @confirm="submit()"/>
        <button class="fc-main" :disabled="(!draft.trim()&&!image)||busy||loading" @click="submit()">发送</button>
      </view>
    </view>
  </view>
</template>
<style scoped>
.fc-thread{padding:0 14px 130px}
.fc-actions{background:white;padding:8px 16px;position:sticky;top:calc(55px + var(--status-bar-height,0px));margin:0 -14px;z-index:3}
.fc-reminder{text-align:center;padding-top:14px}
.fc-message{margin:16px 0;display:flex;flex-direction:column;align-items:flex-start;gap:4px}
.fc-bubble{background:white;padding:10px 13px;border-radius:2px 14px 14px;max-width:min(72vw,450px);color:#1c2c35;white-space:pre-wrap;font-size:15px}
.fc-self{align-items:flex-end}
.fc-self .fc-bubble{background:var(--chat);border-radius:14px 2px 14px 14px}
.fc-attachment{display:block;width:min(46vw,210px);border-radius:9px}
</style>
