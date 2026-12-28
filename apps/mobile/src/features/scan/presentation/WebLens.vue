<script setup lang="ts">
import { onBeforeUnmount, onDeactivated, onMounted, ref } from 'vue'
import { decodeQr, drawFrame, readQrImage } from '../application/web-image.h5'
import { chooseWechatImage, prepareWechat } from '../data/wechat-scan.h5'

const props = defineProps<{ mode: 'photo' | 'qr' }>()
const emit = defineEmits<{ decoded: [value: string] }>()
const host = ref<HTMLElement | { $el: HTMLElement }>()
const live = ref(false)
const busy = ref(false)
const note = ref('')
const qr = props.mode === 'qr'
const mobile = /Android|iPhone|iPad|MicroMessenger/i.test(navigator.userAgent) || navigator.maxTouchPoints > 0
let player: HTMLVideoElement | undefined
let stream: MediaStream | undefined
let timer: number | undefined
let session = 0
let opening = false

// 权限弹窗、微信和相册都可能在切换模式后才返回。
function stop() {
  session++
  opening = false
  clearTimeout(timer)
  stream?.getTracks().forEach(track => track.stop())
  stream = undefined
  if (player) {
    player.srcObject = null
    player.remove()
    player = undefined
  }
  live.value = false
  busy.value = false
  note.value = ''
}

function report(id: number, message: string) {
  if (id !== session) return
  stop()
  note.value = message
}

function decoded(id: number, value: string) {
  if (id !== session) return
  stop()
  emit('decoded', value)
}

async function detect(id: number) {
  if (id !== session || !player) return
  try {
    const result = await decodeQr(player)
    if (result) return decoded(id, result)
    if (id === session) timer = window.setTimeout(() => void detect(id), 200)
  } catch {
    report(id, '暂时无法识别，请重试或从相册选码')
  }
}

async function preview(id: number) {
  if (id !== session) return
  if (document.hidden) return report(id, '相机已暂停')
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    return report(id, !window.isSecureContext ? '请用 HTTPS 打开网页，或从相册选图'
      : qr ? '当前浏览器不支持取景，请从相册选码' : '请点拍照调用系统相机，或从相册选图')
  }
  busy.value = true
  opening = true
  note.value = '正在打开相机…'
  try {
    const source = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1440 }, height: { ideal: 1080 } },
      audio: false,
    })
    if (id !== session || !host.value || document.hidden) {
      source.getTracks().forEach(track => track.stop())
      return
    }
    stream = source
    const video = document.createElement('video')
    player = video
    video.autoplay = true
    video.muted = true
    video.playsInline = true
    video.setAttribute('webkit-playsinline', 'true')
    video.setAttribute('x5-playsinline', 'true')
    video.style.cssText = 'width:100%;height:100%;object-fit:cover;display:block'
    const element = '$el' in host.value ? host.value.$el : host.value
    element.appendChild(video)
    source.getVideoTracks()[0].onended = () => report(id, '相机已关闭，点击重新打开')
    video.srcObject = source
    await video.play()
    if (id !== session) return
    opening = false
    busy.value = false
    note.value = ''
    live.value = true
    if (qr) void detect(id)
  } catch (error) {
    const name = (error as Error).name
    report(id, name === 'NotAllowedError' || name === 'SecurityError'
      ? '请在微信或浏览器设置中允许相机权限，也可从相册选图'
      : '相机不可用，请关闭占用相机的应用或从相册选图')
  }
}

async function start() {
  stop()
  const id = session
  if (!qr) return preview(id)
  busy.value = true
  note.value = '准备扫码…'
  const wx = await prepareWechat()
  if (id !== session) return
  if (wx) {
    try {
      wx.scanQRCode({
        needResult: 1, scanType: ['qrCode'],
        success: ({ resultStr }) => decoded(id, resultStr || ''),
        cancel: () => report(id, '已取消扫码'),
        fail: () => { void preview(id) },
      })
      return
    } catch { /* 微信接口不可用时继续网页取景 */ }
  }
  await preview(id)
}

function openPicker(options: UniApp.ChooseImageOptions) {
  const id = session
  if (!chooseWechatImage(options, () => id === session)) uni.chooseImage(options)
}

function chooseCode() {
  stop()
  const id = session
  openPicker({
    count: 1, sourceType: ['album'], sizeType: ['original'],
    async success({ tempFilePaths }) {
      const path = Array.isArray(tempFilePaths) ? tempFilePaths[0] : tempFilePaths
      if (!path || id !== session) {
        if (path?.startsWith('blob:')) URL.revokeObjectURL(path)
        return
      }
      note.value = '正在识别图片…'
      try {
        const value = await readQrImage(path)
        if (value) decoded(id, value)
        else report(id, '图片中未找到二维码，请选择更清晰的图片')
      } catch { report(id, '无法读取这张图片，请重新选择') }
    },
    fail: (e) => report(id, /cancel|取消/i.test(e.errMsg) ? '' : '无法打开相册，请检查照片权限'),
  })
}

function pickPhoto(options: UniApp.ChooseImageOptions) {
  if (options.sourceType?.[0] === 'album' || !live.value || !player) {
    stop()
    openPicker(options)
    return
  }
  try {
    const frame = drawFrame(player, 1600)
    stop()
    const id = session
    frame.canvas.toBlob(blob => {
      if (id !== session) return
      if (!blob) return report(id, '未能拍照，请重试')
      const path = URL.createObjectURL(blob)
      options.success?.({ tempFilePaths: [path], tempFiles: [{ path, size: blob.size }] })
    }, 'image/jpeg', 0.9)
  } catch { report(session, '未能拍照，请重试') }
}

function pause() {
  // 打开微信原生扫码器或文件选择器也会隐藏网页，要保留其回调。
  if (stream || opening) report(session, '相机已暂停')
}
function onVisibility() {
  if (document.hidden) pause()
}
onMounted(() => {
  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('pagehide', pause)
  if (qr) void start()
  else {
    void prepareWechat()
    if (mobile) void start()
  }
})
onDeactivated(stop)
onBeforeUnmount(() => {
  stop()
  document.removeEventListener('visibilitychange', onVisibility)
  window.removeEventListener('pagehide', pause)
})
defineExpose({ start, stop, pickPhoto })
</script>

<template>
  <view class="lens" :class="{ 'lens--qr': qr }" data-testid="web-lens">
    <view class="lens__frame">
      <view ref="host" class="lens__preview" />
      <template v-if="!live">
        <image v-if="!qr && !note" class="lens__guide" src="./photo-guide.svg" mode="aspectFit" />
        <text v-if="note || qr" class="lens__note" role="status" data-testid="lens-note">{{ note || '点击打开相机扫描' }}</text>
      </template>
      <view v-if="qr" class="lens__corners" />
      <button v-if="live" class="lens__close" data-testid="lens-close" @click="stop">关闭相机</button>
      <button v-else-if="!qr && !busy && mobile" class="lens__close" data-testid="lens-open" @click="start">打开相机</button>
    </view>
    <template v-if="qr">
      <text class="lens__lead">将二维码放入框内，自动识别</text>
      <text class="lens__hint">可识别平台的商品、店铺、活动和场馆二维码</text>
      <view class="lens__row">
        <button v-if="!live" class="lens__button" data-testid="scan-start" @click="start">{{ busy ? '重新打开' : '打开相机扫描' }}</button>
        <button class="lens__button" data-testid="scan-code-album" @click="chooseCode">相册识码</button>
      </view>
    </template>
  </view>
</template>

<style scoped>
.lens { width: 100%; display: flex; flex-direction: column; align-items: center; margin-bottom: 16px; }
.lens--qr { flex: 1; justify-content: center; padding: 12px 0; margin-bottom: 0; }
.lens__frame { position: relative; width: min(100%, 420px); height: clamp(154px, 35vh, 370px); border-radius: 16px; overflow: hidden; display: flex; align-items: center; justify-content: center; }
.lens--qr .lens__frame { width: min(72vw, 36vh, 300px); height: min(72vw, 36vh, 300px); background: #0d1014; }
.lens__preview, .lens__corners { position: absolute; inset: 0; }
.lens__corners { border: 3px solid #ff6a00; border-radius: 16px; pointer-events: none; }
.lens__guide { width: 88%; height: 84%; }
.lens__note { padding: 0 16px; color: #ffcfad; font-size: 14px; line-height: 1.6; text-align: center; }
.lens__lead { margin-top: 12px; font-size: 15px; }
.lens__hint { margin-top: 5px; color: #cbd2dc; font-size: 12px; }
.lens__row { display: flex; gap: 12px; margin-top: 12px; }
button { margin: 0; border: 1px solid #80868e; background: transparent; border-radius: 22px; color: white; font-size: 14px; padding: 0 14px; line-height: 40px; }
button::after { border: 0; }
.lens__close { position: absolute; bottom: 10px; right: 10px; background: rgba(0,0,0,.65); font-size: 12px; line-height: 32px; }
</style>
