<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import LineIcon from '../../shared/ui/LineIcon.vue'
import { sameBookingRequestOwner } from '../inspection/application/service-flow/booking-auth-context'
import { api, back, canWrite, chatEnabled, identityVersion, linkEnabled, errorText, isAuth, go, login, path, pilot, token,
  type Profile, type Post, type Remark, type Feed } from './circle'
import { CIRCLE_PREVIEW_ENABLED } from './application/circle-preview'
import CircleEditor from './CircleEditor.vue'
import CircleProfile from './CircleProfile.vue'
import CircleInbox from './CircleInbox.vue'
import CircleChat from './CircleChat.vue'
import CircleLink from './CircleLink.vue'
import CircleIdentityCheck from './CircleIdentityCheck.vue'
import { identityBlocked, useIdentityGuard } from './circle-identity'
import CircleDetail from './CircleDetail.vue'
import './circle.css'

const titles = { link: '身份关联', chat: '私信', inbox: '圈内消息', profile: '个人主页', edit: '发布帖子', post: '帖子详情' }
const props = defineProps<{ page: keyof typeof titles; args: Record<string,string>; active: boolean }>()
const visible = useIdentityGuard(() => props.active)
const peer = ref<Profile>()
const canChat = ref(false)
const canLink = ref(false)
const invitable = ref(false)
const link = ref<InstanceType<typeof CircleLink>>()
const unread = ref(0)
const heading = computed(() => {
  if (props.page === 'chat' && peer.value) return peer.value.name
  if (props.page === 'inbox' && unread.value) return '圈内消息（' + unread.value + ' 条未读）'
  return props.page === 'edit' && props.args.id ? '编辑帖子' : titles[props.page]
})
const enabled = CIRCLE_PREVIEW_ENABLED && (props.page !== 'link' || linkEnabled) && (props.page !== 'edit' || canWrite) && (props.page !== 'chat' || chatEnabled)
const failed = ref('')
const unauthorized = ref(false)
const ready = ref(false)
const chat = ref<InstanceType<typeof CircleChat>>()
const inbox = ref<InstanceType<typeof CircleInbox>>()
const person = ref<Profile>()
const post = ref<Post>()
const posts = ref<Post[]>([])
const comments = ref<Remark[]>([])
const categories = ref<Feed['categories']>([])
const hasMore = ref(false)
const moreError = ref(false)
const loading = ref(false)
let seq = 0
const generation = ref(0)
let owner = token()
let current = 0
let replaced = false

function clear() {
  ++seq
  ++generation.value
  canChat.value = canLink.value = false
  unread.value = 0
  ready.value = false
  post.value = person.value = peer.value = undefined
  posts.value = []
  comments.value = []
  hasMore.value = false
}
async function refresh(append = false) {
  if (!enabled || !visible.value || (append && (!hasMore.value || loading.value))) return
  if (owner !== token() && !sameBookingRequestOwner(owner, token())) clear()
  owner = token()
  replaced = false
  const { page, args } = props
  if (page === 'edit' && ready.value) return
  const key = ++seq
  const requested = append ? current + 1 : 1
  failed.value = ''
  unauthorized.value = false
  moreError.value = false
  loading.value = true
  try {
    if (!owner && page !== 'post' && !(page === 'profile' && args.userId)) {
      unauthorized.value = true
      throw new Error('登录后继续使用飞行圈')
    }
    if (page === 'link') {
      if (ready.value) void link.value?.load()
    } else if (page === 'chat') {
      if (!args.userId) throw new Error('未指定收信人')
      if (ready.value) void chat.value?.load()
    } else if (page === 'inbox') {
      if (ready.value) void inbox.value?.load()
    } else if (page === 'edit') {
      const feed = await api('feed', { scope: 'MINE' })
      if (key !== seq) return
      if (!feed.canPost) throw new Error(feed.me?.banned ? '当前身份已被禁言' : '暂未开放发帖')
      categories.value = feed.categories.filter(c => c.enabled)
      if (args.id) {
        const item = await api('post', { id: args.id })
        if (key !== seq) return
        if (!item.post.mine) throw new Error('仅作者可以编辑帖子')
        post.value = item.post
      }
    } else if (page === 'post') {
      if (!args.id) throw new Error('未指定帖子')
      const result = await api('post', { id: args.id }, requested)
      if (key !== seq) return
      canChat.value = !!result.canChat
      post.value = result.post
      comments.value = append ? [...comments.value, ...result.comments] : result.comments
      hasMore.value = result.hasMore
    } else {
      const result = await api('profile', { userId: args.userId }, requested)
      if (key !== seq) return
      canChat.value = !!result.canChat
      canLink.value = !!result.canLink
      invitable.value = !!result.invitable
      person.value = result.profile
      posts.value = append ? [...posts.value, ...result.items] : result.items
      hasMore.value = result.hasMore
    }
    current = requested
    ready.value = true
  } catch (e) {
    if (key !== seq) return
    if (append && !isAuth(e)) moreError.value = true
    else {
      failed.value = errorText(e)
      unauthorized.value = unauthorized.value || isAuth(e)
    }
  } finally {
    if (key === seq) loading.value = false
  }
}
watch(identityVersion, () => {
  clear()
  replaced = props.active
  if (replaced) failed.value = '身份已切换，请重新加载'
}, { flush:'sync' })
watch(visible, active => { if (!active) ++seq; else if (!replaced) void refresh() }, { immediate: true })
</script>

<template>
  <CircleIdentityCheck v-if="identityBlocked" />
  <view v-show="!identityBlocked" :key="generation" class="fc fc-detail" :class="{'fc-pilot':pilot}" :data-testid="'circle-page-'+page">
    <view class="fc-bar">
      <button aria-label="返回" @click="back"><LineIcon name="back" :size="21"/></button>
      <text class="fc-strong fc-cut fc-flex">{{heading}}</text>
      <button v-if="page==='chat' && peer" class="fc-link" @click="go('profile',{userId:peer.userId})">查看主页</button>
      <button v-else-if="enabled && page!=='edit'" aria-label="刷新" @click="refresh()"><LineIcon name="refresh" :size="19"/></button>
    </view>
    <view v-if="!enabled" class="fc-empty">此功能暂未开放</view>
    <view v-else-if="failed" class="fc-empty">
      <text>{{failed}}</text>
      <button v-if="unauthorized" class="fc-main" @click="login(path(page,args))">登录</button>
      <button v-else class="fc-lite" @click="refresh()">重新加载</button>
    </view>
    <view v-else-if="!ready" class="fc-empty">正在加载…</view>
    <CircleLink v-else-if="page==='link'" ref="link" :active="visible" />
    <CircleChat v-else-if="page==='chat'" ref="chat" :user-id="args.userId" :active="visible" @peer="peer=$event" />
    <CircleInbox v-else-if="page==='inbox'" ref="inbox" :active="visible" @unread="unread=$event" />
    <CircleEditor v-else-if="page==='edit'" :args="args" :post="post" :categories="categories"/>
    <CircleDetail v-else-if="page==='post' && post" :can-chat="canChat" :post="post" :comments="comments" @refresh="refresh()">
      <button v-if="hasMore" class="fc-link fc-wide" :disabled="loading" @click="refresh(true)">
        {{loading?'加载中…':moreError?'加载失败，点此重试':'查看更多评论'}}
      </button>
    </CircleDetail>
    <CircleProfile v-else-if="page==='profile' && person" :active="visible" :args="args" :can-chat="canChat" :invitable="invitable" :can-link="canLink" :person="person" :posts="posts" @refresh="refresh()">
      <button v-if="hasMore" class="fc-link fc-wide" :disabled="loading" @click="refresh(true)">
        {{loading?'加载中…':moreError?'加载失败，点此重试':'查看更多帖子'}}
      </button>
    </CircleProfile>
  </view>
</template>
