<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'

import LineIcon from '@/shared/ui/LineIcon.vue'
import {
  MP_MEDIA_PERMISSION_DENIED,
  MpMediaError,
  chooseMpImages,
  formatMpMediaErrorMessage,
} from '@/shared/platform/media'
import { openMpSetting, setMpUnloadAlert } from '@/shared/platform/navigation'
import type { ProfileDraft, UserProfile } from '../../data/profile-api'
import CreatorHeader from '../publish/CreatorHeader.vue'

const props = defineProps<{ profile: UserProfile | null; pending: boolean; error: string }>()
const emit = defineEmits<{ back: []; edit: []; retry: []; save: [draft: ProfileDraft] }>()
const nickname = ref('')
const bio = ref('')
const photoPath = ref('')
const removed = ref(false)
const broken = ref(false)
const photoError = ref('')
const photo = computed(() => photoPath.value || (!removed.value && props.profile?.avatarUrl) || '')
const nameCount = computed(() => Array.from(nickname.value.trim()).length)
const bioCount = computed(() => Array.from(bio.value.trim()).length)
const changed = computed(() => !!photoPath.value || removed.value
  || nickname.value.trim() !== (props.profile?.nickname || '') || bio.value.trim() !== (props.profile?.bio || ''))
const problem = computed(() => {
  if (nameCount.value > 20) return '昵称最多 20 个字'
  if (bioCount.value > 100) return '个人简介最多 100 个字'
  if (photoPath.value && broken.value) return '无法读取照片，请重新选择'
  return ''
})

watch(() => props.profile, (value) => {
  nickname.value = value?.nickname || ''
  bio.value = value?.bio || ''
  removed.value = false
  photoPath.value = ''
  photoError.value = ''
  broken.value = false
}, { immediate: true })

function choose(): void {
  const profile = props.profile
  if (!profile || props.pending) return
  // Both album and WeChat avatar paths are compressed once, when saving the profile.
  void chooseMpImages({ count: 1, photoUsage: 'original', sourceType: ['album', 'camera'] }).then(
    (files) => {
      if (profile !== props.profile || props.pending) return
      const file = files[0]
      if (!file?.path) return
      if (file.size && file.size > 5 * 1024 * 1024) {
        photoError.value = '照片超过 5 MB，请重新选择'
        return
      }
      if (file.type?.startsWith('image/') && !/^image\/(?:jpe?g|png)$/i.test(file.type)) {
        photoError.value = '请选择 JPG 或 PNG 格式的照片'
        return
      }
      photoPath.value = file.path
      removed.value = false
      broken.value = false
      photoError.value = ''
      emit('edit')
    },
    (err) => {
      if (err instanceof MpMediaError && err.code === MP_MEDIA_PERMISSION_DENIED) {
        uni.showModal({
          title: '需要相册或相机权限',
          content: '请在设置中开启权限后再选择照片',
          confirmText: '去设置',
          success: (res) => {
            if (res.confirm) openMpSetting()
          },
        })
        return
      }
      photoError.value = formatMpMediaErrorMessage(err, '照片')
    },
  )
}

function remove(): void {
  photoPath.value = ''
  removed.value = !!props.profile?.avatarUrl
  photoError.value = ''
  broken.value = false
  emit('edit')
}

function onChooseAvatar(event: unknown): void {
  if (!props.profile || props.pending) return
  const avatarUrl = (event as { detail?: { avatarUrl?: unknown } } | null)?.detail?.avatarUrl
  if (typeof avatarUrl !== 'string' || !avatarUrl.trim()) {
    photoError.value = '未获取到头像，请重试'
    return
  }
  photoPath.value = avatarUrl.trim()
  removed.value = false
  broken.value = false
  photoError.value = ''
  emit('edit')
}

function onNicknameChange(event: unknown): void {
  const value = (event as { detail?: { value?: unknown } } | null)?.detail?.value
  if (typeof value === 'string') {
    nickname.value = value
  }
  emit('edit')
}

// #ifdef MP-WEIXIN
watch(changed, (dirty) => {
  setMpUnloadAlert(dirty && !props.pending, '资料修改尚未保存，确定离开吗？')
})
onBeforeUnmount(() => { setMpUnloadAlert(false) })
// #endif

function submit(): void {
  if (props.pending || !props.profile || !changed.value || problem.value) return
  // #ifdef MP-WEIXIN
  setMpUnloadAlert(false)
  // #endif
  emit('save', { nickname: nickname.value, bio: bio.value, photoPath: photoPath.value, removeAvatar: removed.value })
}
</script>

<template>
  <view class="profile" data-testid="profile-editor">
    <CreatorHeader title="编辑资料" test-id="profile" @back="(!pending || !profile) && emit('back')">
      <button v-if="profile" class="save" data-testid="profile-save" :disabled="pending || !changed || !!problem" @click="submit">
        {{ pending ? '保存中' : '保存' }}
      </button>
    </CreatorHeader>
    <view v-if="!profile" class="loading">
      <text>{{ error || '正在加载个人资料…' }}</text>
      <button v-if="error" class="action" data-testid="profile-retry" @click="emit('retry')">重新加载</button>
    </view>
    <template v-else>
      <view class="picture">
        <!-- #ifdef MP-WEIXIN -->
        <button class="picker" data-testid="profile-photo" aria-label="选择头像" open-type="chooseAvatar" :disabled="pending" @chooseavatar="onChooseAvatar">
          <view class="avatar">
            <image v-if="photo && !broken" :key="photo" class="photo" mode="aspectFill" :src="photo"
                   data-testid="profile-avatar" @error="broken = true" lazy-load />
            <LineIcon v-else name="person" color="#d26b28" :size="46" :stroke-width="1.5" />
          </view>
          <view class="camera"><LineIcon name="camera" color="#fff" :size="19" /></view>
        </button>
        <view class="links">
          <button class="action" open-type="chooseAvatar" :disabled="pending" @chooseavatar="onChooseAvatar">{{ photo ? '更换头像' : '设置头像' }}</button>
          <button class="action" data-testid="profile-choose-image" :disabled="pending" @tap="choose">相册或拍照</button>
          <button v-if="photo" class="action secondary" data-testid="profile-remove" :disabled="pending" @click="remove">移除头像</button>
        </view>
        <!-- #endif -->
        <!-- #ifndef MP-WEIXIN -->
        <button class="picker" data-testid="profile-photo" aria-label="选择头像" :disabled="pending" @click="choose">
          <view class="avatar">
            <image v-if="photo && !broken" :key="photo" class="photo" mode="aspectFill" :src="photo"
                   data-testid="profile-avatar" @error="broken = true" lazy-load />
            <LineIcon v-else name="person" color="#d26b28" :size="46" :stroke-width="1.5" />
          </view>
          <view class="camera"><LineIcon name="camera" color="#fff" :size="19" /></view>
        </button>
        <view class="links">
          <button class="action" :disabled="pending" @click="choose">{{ photo ? '更换头像' : '设置头像' }}</button>
          <button v-if="photo" class="action secondary" data-testid="profile-remove" :disabled="pending" @click="remove">移除头像</button>
        </view>
        <!-- #endif -->
        <text v-if="photoError" class="hint invalid" role="alert">{{ photoError }}</text>
        <text v-else class="hint">JPG 或 PNG，最多 5 MB，居中裁剪为正方形</text>
      </view>

      <view class="fields">
        <view class="row">
          <text class="label">昵称</text>
          <!-- #ifdef MP-WEIXIN -->
          <input v-model="nickname" type="nickname" aria-label="昵称" data-testid="profile-nickname" placeholder="点击可使用微信昵称"
                 placeholder-style="color:#9198a5" :disabled="pending" :maxlength="40"
                 @input="emit('edit')" @blur="onNicknameChange" @change="onNicknameChange" />
          <!-- #endif -->
          <!-- #ifndef MP-WEIXIN -->
          <input v-model="nickname" aria-label="昵称" data-testid="profile-nickname" placeholder="输入昵称"
                 placeholder-style="color:#9198a5" :disabled="pending" :maxlength="40" @input="emit('edit')" />
          <!-- #endif -->
          <text :class="['count', { invalid: nameCount > 20 }]">{{ nameCount }}/20</text>
        </view>
        <view class="row intro">
          <text class="label">个人简介</text>
          <textarea v-model="bio" aria-label="个人简介" data-testid="profile-bio" placeholder="介绍一下自己吧"
                    placeholder-style="color:#9198a5" :disabled="pending" :maxlength="200" :cursor-spacing="100" @input="emit('edit')" />
          <text :class="['count', { invalid: bioCount > 100 }]">{{ bioCount }}/100</text>
        </view>
      </view>
      <text v-if="problem || error" class="message invalid" data-testid="profile-error" role="alert">{{ problem || error }}</text>
      <view class="notice">
        <LineIcon name="info" color="#737c8b" :size="16" />
        <text>头像、昵称和个人简介会公开显示。昵称留空时，公开作品仍显示打码后的用户名。</text>
      </view>
    </template>
  </view>
</template>

<style scoped>
.profile { min-height: 100vh; box-sizing: border-box; padding-bottom: calc(32px + env(safe-area-inset-bottom)); color: #202c42; background: #f6f7fb; }
button { padding: 0; margin: 0; border: 0; background: transparent; line-height: 1.4; }
button::after { border: 0; }
button[disabled] { background: transparent; }
.save { min-width: 62px; margin-right: 8px; padding: 0 12px; line-height: 34px; color: white; background: #f86605; font-size: 15px; font-weight: 600; border-radius: 18px; }
.save[disabled] { background: #ffedde; color: #a7571e; }
.loading, .picture { display: flex; flex-direction: column; align-items: center; }
.loading { padding: 110px 16px 0; color: #677085; font-size: 15px; }
.picture { padding: 26px 12px 22px; background: #fff; }
.picker { position: relative; overflow: visible; border-radius: 50%; }
.avatar { display: flex; align-items: center; justify-content: center; width: 92px; height: 92px; border-radius: 50%; background: #fff0e1; }
.photo { width: 100%; height: 100%; border-radius: 50%; }
.camera { position: absolute; bottom: 0; right: 0; display: flex; align-items: center; justify-content: center; width: 28px; height: 28px; border: 2px solid #fff; border-radius: 50%; background: #fa6906; }
.links { display: flex; flex-wrap: wrap; justify-content: center; align-items: center; margin-top: 3px; }
.action { padding: 0 13px; font-size: 15px; line-height: 44px; font-weight: 500; color: #c85400; }
.secondary { color: #697385; }
.secondary::before { content: ''; position: absolute; height: 14px; width: 1px; top: 15px; left: 0; background: #e6e9ee; }
.count, .hint { font-size: 12px; color: #707989; line-height: 18px; }
.fields { margin-top: 10px; padding: 0 18px; background: #fff; }
.row { display: flex; align-items: center; gap: 12px; min-height: 62px; }
.label { flex: none; width: 66px; font-weight: 500; font-size: 16px; }
.row input, .row textarea { flex: 1; font-size: 16px; color: #222939; min-width: 0; }
.row input { height: 44px; }
.intro { border-top: 1px solid #edf0f4; padding: 18px 0 12px; position: relative; align-items: flex-start; line-height: 24px; }
.intro textarea { height: 98px; line-height: 24px; margin-bottom: 20px; }
.intro .count { position: absolute; bottom: 12px; right: 0; }
.notice, .message { display: flex; align-items: flex-start; margin: 14px 18px 0; gap: 7px; font-size: 13px; color: #697385; line-height: 20px; }
.notice text { flex: 1; margin-top: -2px; }
.invalid { color: #b83b22; }
</style>
