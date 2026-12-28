<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import type { MapPoint } from '@/features/place/domain/map-place'
import { currentOrDefaultCity } from '@/shared/city/application/current-or-default-city'
import type { PlatformProvince } from '@/shared/city/domain/city-directory'
import { useCurrentCityStore } from '@/shared/city/state/current-city'
import { ApiRequestError } from '@/shared/http/public-api-request'
import { chooseMpWechatAddress } from '@/shared/platform/address'
import { openMpSetting } from '@/shared/platform/navigation'
import RegionPickSheet from '@/shared/region/RegionPickSheet.vue'
import AppPageHeader from '@/shared/ui/AppPageHeader.vue'
import LineIcon from '@/shared/ui/LineIcon.vue'

import { describeRegion, regionOfCity } from '../application/address-book'
import {
  EMPTY_ADDRESS_FORM,
  composeAddressDetail,
  findAddressFormProblems,
  formFromAddress,
  formatAddressLine,
  maskPhone,
  parseSmartAddressText,
  splitAddressDetail,
  stripRegionPrefix,
  trimAddressForm,
} from '../application/address-form'
import { addressApi } from '../data/address-api-client'
import { regionDirectoryApi } from '../data/region-api-client'
import {
  ADDRESS_DETAIL_MAX_LENGTH,
  ADDRESS_LIMIT,
  ADDRESS_LOCATION_NAME_MAX_LENGTH,
  ADDRESS_NAME_MAX_LENGTH,
  ADDRESS_PRESET_TAGS,
  ADDRESS_TAG_MAX_LENGTH,
  type Address,
  type AddressForm,
} from '../domain/address'
import AddressMapCard, { type AddressMapPickPayload } from './AddressMapCard.vue'

const props = defineProps<{
  // Null for a guest. The page host reads it again every time the page is shown.
  accessToken: string | null
  refreshKey: number
  // Opened from the confirm page: tapping an address uses it for that order.
  selecting: boolean
  selectedAddressId: string | null
}>()

const emit = defineEmits<{
  back: []
  login: []
  choose: [addressId: string]
}>()

type ListState = { kind: 'loading' } | { kind: 'ready' } | { kind: 'error' }
type SheetMode = 'closed' | 'add' | 'edit'

const PIN_ICON = 'M12 21s-7-6-7-11a7 7 0 0 1 14 0c0 5-7 11-7 11zM12 12.5a2.5 2.5 0 1 0 0-5a2.5 2.5 0 0 0 0 5z'
const PASTE_ICON = 'M9 4h6a1 1 0 0 1 1 1v1h2a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h2V5a1 1 0 0 1 1-1zm0 2v1h6V6H9z'

const state = ref<ListState>({ kind: 'loading' })
const addresses = ref<Address[]>([])
const sheet = ref<SheetMode>('closed')
const editingId = ref<string | null>(null)
const form = ref<AddressForm>({ ...EMPTY_ADDRESS_FORM })
const streetAddress = ref('')
const houseNo = ref('')
const smartOpen = ref(false)
const smartText = ref('')
const smartFeedback = ref('')
const customTagOpen = ref(false)
const customTagInput = ref('')
const sheetError = ref('')
const saving = ref(false)
const deleteAsked = ref(false)
const pickingRegion = ref(false)
const addressRevision = ref(0)
const provinces = ref<PlatformProvince[]>([])
const currentCityStore = useCurrentCityStore()
let requestVersion = 0

const composedDetail = computed(() => composeAddressDetail(streetAddress.value, houseNo.value))
const detailTooLong = computed(() => composedDetail.value.length > ADDRESS_DETAIL_MAX_LENGTH)
const phoneInvalidHint = computed(() => {
  const digits = form.value.phone.trim()
  return digits.length === 11 && !/^1[3-9]\d{9}$/.test(digits)
})

const currentRegionPair = computed(() => regionOfCity(provinces.value, form.value.cityCode))
const regionText = computed(() => describeRegion(provinces.value, currentRegionPair.value))

const selectedRegionNames = computed<{ provinceName: string | null; cityName: string | null }>(() => {
  const province = provinces.value.find((item) => item.code === currentRegionPair.value.provinceCode)
  const city = province?.cities.find((item) => item.code === currentRegionPair.value.cityCode)
  if (city) {
    return { provinceName: province?.name ?? null, cityName: city.name }
  }
  const fallback = currentOrDefaultCity(currentCityStore.currentCity)
  if (fallback && fallback.code === form.value.cityCode) {
    return { provinceName: null, cityName: fallback.name }
  }
  return { provinceName: null, cityName: null }
})

const effectiveMapCityCode = computed(() =>
  form.value.cityCode || currentOrDefaultCity(currentCityStore.currentCity)?.code || '370500')

const currentPoint = computed<MapPoint | null>(() => {
  const { latitude, longitude } = form.value
  if (typeof latitude === 'number' && typeof longitude === 'number'
    && Number.isFinite(latitude) && Number.isFinite(longitude)) {
    return { latitude, longitude }
  }
  return null
})

const editingDefault = computed(() =>
  sheet.value === 'edit' && addresses.value.find((item) => item.addressId === editingId.value)?.isDefault === true)

const problems = computed(() => findAddressFormProblems({
  ...form.value,
  detail: composedDetail.value,
}))
const canSave = computed(() => !saving.value && problems.value.length === 0)

function isUnauthorized(error: unknown): boolean {
  return error instanceof ApiRequestError
    && (error.status === 401 || error.code === 'COMMON_UNAUTHORIZED')
}

function valueOf(event: Event): string {
  return (event as Event & { detail?: { value?: string } }).detail?.value?.toString() ?? ''
}

function syncDetail(): void {
  form.value = {
    ...form.value,
    detail: composeAddressDetail(streetAddress.value, houseNo.value),
  }
}

function setStreetAddress(value: string): void {
  streetAddress.value = value
  syncDetail()
}

function setHouseNo(value: string): void {
  houseNo.value = value
  syncDetail()
}

function setField(key: 'recipientName' | 'phone', value: string): void {
  form.value = { ...form.value, [key]: value }
}

function tagToneClass(tag: string | null | undefined): string {
  if (tag === '家') return 'addresses__tag--home'
  if (tag === '公司') return 'addresses__tag--work'
  if (tag === '学校') return 'addresses__tag--school'
  return 'addresses__tag--custom'
}

function toggleTag(tag: string): void {
  const next = form.value.tag === tag ? null : tag
  form.value = { ...form.value, tag: next }
  if (next && (ADDRESS_PRESET_TAGS as readonly string[]).includes(next)) {
    customTagOpen.value = false
  }
}

function openCustomTag(): void {
  const existing = form.value.tag && !(ADDRESS_PRESET_TAGS as readonly string[]).includes(form.value.tag)
    ? form.value.tag
    : ''
  customTagInput.value = existing
  customTagOpen.value = true
}

function applyCustomTag(): void {
  const trimmed = customTagInput.value.trim().slice(0, ADDRESS_TAG_MAX_LENGTH)
  form.value = { ...form.value, tag: trimmed || null }
  customTagOpen.value = false
}

async function load(): Promise<void> {
  const token = props.accessToken
  if (!token) {
    emit('login')
    return
  }
  const requested = ++requestVersion
  if (state.value.kind !== 'ready') state.value = { kind: 'loading' }
  try {
    const loaded = await addressApi.list(token)
    if (requested !== requestVersion) return
    addresses.value = loaded
    state.value = { kind: 'ready' }
  } catch (error) {
    if (requested !== requestVersion) return
    if (isUnauthorized(error)) {
      emit('login')
      return
    }
    state.value = { kind: 'error' }
  }
}

async function ensureProvinces(): Promise<void> {
  if (provinces.value.length > 0) return
  try {
    provinces.value = (await regionDirectoryApi.load()).provinces
  } catch {
    sheetError.value = '地区列表没有读出来，请稍后重试'
  }
}

function openAdd(): void {
  const defaultCity = currentOrDefaultCity(currentCityStore.currentCity)?.code ?? ''
  sheet.value = 'add'
  editingId.value = null
  form.value = {
    ...EMPTY_ADDRESS_FORM,
    cityCode: defaultCity,
    isDefault: addresses.value.length === 0,
    locationName: null,
    latitude: null,
    longitude: null,
    tag: null,
  }
  streetAddress.value = ''
  houseNo.value = ''
  smartOpen.value = false
  smartText.value = ''
  smartFeedback.value = ''
  customTagOpen.value = false
  customTagInput.value = ''
  sheetError.value = ''
  deleteAsked.value = false
  pickingRegion.value = false
  void ensureProvinces()
}

async function importWechatAddress(): Promise<void> {
  if (addresses.value.length >= ADDRESS_LIMIT) return
  try {
    const picked = await chooseMpWechatAddress()
    if (!picked) return
    await ensureProvinces()
    let matchedCityCode = currentOrDefaultCity(currentCityStore.currentCity)?.code ?? ''
    const provinceClean = picked.provinceName.replace(/(省|市|自治区|壮族自治区|回族自治区|维吾尔自治区|特别行政区)$/g, '')
    const cityClean = picked.cityName.replace(/(市|地区|盟|自治州)$/g, '')
    for (const province of provinces.value) {
      if (provinceClean && !province.name.includes(provinceClean)) continue
      const match = province.cities.find((city) => cityClean && city.name.includes(cityClean))
      if (match) {
        matchedCityCode = match.code
        break
      }
    }
    openAdd()
    form.value = {
      ...form.value,
      recipientName: picked.recipientName.slice(0, ADDRESS_NAME_MAX_LENGTH),
      phone: picked.phone,
      cityCode: matchedCityCode,
    }
    const detail = `${picked.countyName}${picked.detailInfo}`.trim()
    setStreetAddress(detail)
  } catch (error) {
    if (error instanceof Error && error.message === 'ADDRESS_PERMISSION_DENIED') {
      uni.showModal({
        title: '需要地址权限',
        content: '请在权限设置中允许读取微信收货地址',
        confirmText: '去设置',
        success: (res) => {
          if (res.confirm) void openMpSetting()
        },
      })
      return
    }
    uni.showToast({ title: '未能获取微信收货地址，请手动填写', icon: 'none' })
  }
}

function openEdit(address: Address): void {
  sheet.value = 'edit'
  editingId.value = address.addressId
  const initial = formFromAddress(address)
  form.value = {
    ...initial,
    locationName: address.locationName ?? null,
    latitude: address.latitude ?? null,
    longitude: address.longitude ?? null,
    tag: address.tag ?? null,
  }
  const split = splitAddressDetail(address.detail, address.locationName)
  streetAddress.value = split.streetAddress
  houseNo.value = split.houseNo
  smartOpen.value = false
  smartText.value = ''
  smartFeedback.value = ''
  customTagOpen.value = false
  customTagInput.value = ''
  sheetError.value = ''
  deleteAsked.value = false
  pickingRegion.value = false
  void ensureProvinces()
}

function closeSheet(): void {
  if (saving.value) return
  sheet.value = 'closed'
}

async function openRegionPicker(): Promise<void> {
  addressRevision.value++
  await ensureProvinces()
  pickingRegion.value = true
}

function pickCity(cityCode: string): void {
  const changed = cityCode !== form.value.cityCode
  form.value = {
    ...form.value,
    cityCode,
    ...(changed ? { locationName: null, latitude: null, longitude: null } : {}),
  }
  pickingRegion.value = false
}

function cityExistsInDirectory(cityCode: string | null): boolean {
  if (!cityCode) return false
  if (provinces.value.length === 0) return /^[0-9]{6}$/.test(cityCode)
  return provinces.value.some((province) => province.cities.some((city) => city.code === cityCode))
}

function applyMapPick(payload: AddressMapPickPayload): void {
  let nextCityCode = form.value.cityCode
  if (payload.cityCode && cityExistsInDirectory(payload.cityCode)) {
    nextCityCode = payload.cityCode
  }
  const nextLocationName = payload.locationName.trim()
    ? payload.locationName.trim().slice(0, ADDRESS_LOCATION_NAME_MAX_LENGTH)
    : (form.value.locationName ?? null)

  form.value = {
    ...form.value,
    cityCode: nextCityCode,
    locationName: nextLocationName,
    latitude: payload.point.latitude,
    longitude: payload.point.longitude,
  }

  if (payload.streetAddress.trim()) {
    const regionPair = regionOfCity(provinces.value, nextCityCode)
    const province = provinces.value.find((item) => item.code === regionPair.provinceCode)
    const city = province?.cities.find((item) => item.code === regionPair.cityCode)
    const stripped = stripRegionPrefix(
      payload.streetAddress,
      province?.name ?? selectedRegionNames.value.provinceName,
      city?.name ?? selectedRegionNames.value.cityName,
    )
    streetAddress.value = stripped.slice(0, ADDRESS_DETAIL_MAX_LENGTH)
    syncDetail()
  }
}

async function runSmartParse(): Promise<void> {
  const raw = smartText.value.trim()
  if (!raw) {
    smartFeedback.value = '请先粘贴包含姓名、电话或地址的文本'
    return
  }
  addressRevision.value++
  await ensureProvinces()
  const parsed = parseSmartAddressText(raw, provinces.value)
  const recognized: string[] = []

  if (parsed.recipientName) {
    form.value = { ...form.value, recipientName: parsed.recipientName.slice(0, ADDRESS_NAME_MAX_LENGTH) }
    recognized.push('收货人')
  }
  if (parsed.phone) {
    form.value = { ...form.value, phone: parsed.phone }
    recognized.push('手机号')
  }
  if (parsed.cityCode && parsed.cityCode !== form.value.cityCode) {
    form.value = {
      ...form.value,
      cityCode: parsed.cityCode,
      locationName: null,
      latitude: null,
      longitude: null,
    }
    recognized.push('所在地区')
  } else if (parsed.cityCode) {
    recognized.push('所在地区')
  }
  if (parsed.streetAddress) {
    streetAddress.value = parsed.streetAddress
    recognized.push('收货地址')
  }
  if (parsed.houseNo) {
    houseNo.value = parsed.houseNo
    recognized.push('门牌号')
  }
  syncDetail()

  if (recognized.length === 0) {
    smartFeedback.value = '未能自动拆分，请检查粘贴内容或手动填写'
    return
  }
  smartFeedback.value = `已智能填入：${recognized.join('、')}`
}

async function save(): Promise<void> {
  const token = props.accessToken
  syncDetail()
  if (!token || !canSave.value) return
  saving.value = true
  sheetError.value = ''
  try {
    const body = trimAddressForm({
      ...form.value,
      detail: composedDetail.value,
    })
    const saved = sheet.value === 'edit' && editingId.value
      ? await addressApi.update(token, editingId.value, body)
      : await addressApi.create(token, body)
    sheet.value = 'closed'
    await load()
    // A new address made while choosing one is the one the user wants.
    if (props.selecting) emit('choose', saved.addressId)
  } catch (error) {
    if (isUnauthorized(error)) {
      emit('login')
      return
    }
    sheetError.value = error instanceof ApiRequestError ? error.message : '保存失败，请稍后重试'
  } finally {
    saving.value = false
  }
}

async function confirmDelete(): Promise<void> {
  const token = props.accessToken
  const target = editingId.value
  if (!token || !target || saving.value) return
  saving.value = true
  try {
    await addressApi.remove(token, target)
    sheet.value = 'closed'
    await load()
  } catch (error) {
    if (isUnauthorized(error)) {
      emit('login')
      return
    }
    sheetError.value = error instanceof ApiRequestError ? error.message : '删除失败，请稍后重试'
  } finally {
    saving.value = false
  }
}

function tapAddress(address: Address): void {
  if (props.selecting) emit('choose', address.addressId)
}

watch(() => [props.refreshKey, props.accessToken], () => { void load() }, { immediate: true })
</script>

<template>
  <view class="addresses" data-testid="address-book">
    <!-- ==================== 模式一：收货地址列表页 ==================== -->
    <template v-if="sheet === 'closed'">
      <AppPageHeader title="地址管理" test-id="address-book" @back="emit('back')" />

      <view v-if="state.kind === 'loading'" class="addresses__body" aria-label="正在加载">
        <view class="addresses__skeleton" />
        <view class="addresses__skeleton" />
      </view>

      <view v-else-if="state.kind === 'error'" class="addresses__state" data-testid="address-book-error">
        <text class="addresses__state-title">加载失败</text>
        <button class="addresses__state-button" data-testid="address-book-retry" @click="load">重试</button>
      </view>

      <view v-else class="addresses__body">
        <view v-if="selecting && addresses.length > 0" class="addresses__hint">
          <LineIcon name="info" :size="16" color="#ff6a00" :stroke-width="2" />
          <text>从确认订单进入时，点选地址即用于本单</text>
        </view>

        <view
          v-for="address in addresses"
          :key="address.addressId"
          :class="[
            'addresses__card',
            { 'addresses__card--chosen': selecting && address.addressId === selectedAddressId },
          ]"
          :data-testid="`address-${address.addressId}`"
          :data-name="address.recipientName"
        >
          <button class="addresses__main" :data-testid="`address-pick-${address.addressId}`" @click="tapAddress(address)">
            <view class="addresses__top-badges" v-if="address.isDefault || address.tag || address.locationName">
              <text v-if="address.isDefault" class="addresses__default">默认</text>
              <text v-if="address.tag" :class="['addresses__tag', tagToneClass(address.tag)]">{{ address.tag }}</text>
              <view v-if="address.locationName" class="addresses__landmark">
                <LineIcon :d="PIN_ICON" :size="13" color="#ff6a00" :stroke-width="2.1" />
                <text class="addresses__landmark-text">{{ address.locationName }}</text>
              </view>
            </view>

            <text class="addresses__line">{{ formatAddressLine(address) }}</text>

            <view class="addresses__name-line">
              <text class="addresses__name">{{ address.recipientName }}</text>
              <text class="addresses__phone">{{ maskPhone(address.phone) }}</text>
            </view>
          </button>

          <button
            class="addresses__edit"
            :data-testid="`address-edit-${address.addressId}`"
            :aria-label="`编辑${address.recipientName}的地址`"
            @click="openEdit(address)"
          >
            <LineIcon d="M4 20h4L18.5 9.5a2.1 2.1 0 0 0-3-3L5 17zM13.5 7.5l3 3" :size="18" color="#536178" />
            <text>编辑</text>
          </button>
        </view>

        <view v-if="addresses.length === 0" class="addresses__empty" data-testid="address-book-empty">
          <view class="addresses__empty-icon">
            <LineIcon :d="PIN_ICON" :size="28" color="#ff6a00" :stroke-width="1.9" />
          </view>
          <text class="addresses__empty-title">还没有收货地址</text>
          <text class="addresses__empty-sub">支持地图标点选址与智能粘贴识别，快速录入收货信息</text>
        </view>

        <text class="addresses__note">手机号仅用于配送联系，页面展示时打码</text>
      </view>

      <view v-if="state.kind === 'ready'" class="addresses__bar">
        <!-- #ifdef MP-WEIXIN -->
        <button
          :class="['addresses__wx-import', { 'addresses__add--off': addresses.length >= ADDRESS_LIMIT }]"
          :disabled="addresses.length >= ADDRESS_LIMIT"
          @click="importWechatAddress"
        >
          微信地址导入
        </button>
        <!-- #endif -->
        <button
          :class="['addresses__add', { 'addresses__add--off': addresses.length >= ADDRESS_LIMIT }]"
          data-testid="address-add"
          :disabled="addresses.length >= ADDRESS_LIMIT"
          @click="openAdd"
        >
          ＋ 新增收货地址
        </button>
      </view>
    </template>

    <!-- ==================== 模式二：京东/美团式全屏地图选点编辑页 ==================== -->
    <view v-else class="editor" data-testid="address-sheet">
      <AppPageHeader
        :title="sheet === 'edit' ? '编辑收货地址' : '新增收货地址'"
        test-id="address-editor"
        @back="closeSheet"
      >
        <template #right>
          <button
            v-if="sheet === 'edit' && !deleteAsked"
            class="editor__head-delete"
            data-testid="address-delete"
            @click="deleteAsked = true"
          >
            删除
          </button>
        </template>
      </AppPageHeader>

      <view class="editor__scroll">
        <!-- 删除二次确认条 -->
        <view v-if="sheet === 'edit' && deleteAsked" class="editor__delete-ask" role="status">
          <text class="editor__delete-text">确定删除这条收货地址吗？</text>
          <button class="editor__keep" @click="deleteAsked = false">保留</button>
          <button class="editor__delete-confirm" data-testid="address-delete-confirm" @click="confirmDelete">
            确认删除
          </button>
        </view>

        <!-- 1. 顶部交互式地图标点选点卡片 -->
        <AddressMapCard
          :auto-locate="sheet === 'add'"
          :address-revision="addressRevision"
          :city-code="effectiveMapCityCode"
          :city-name="selectedRegionNames.cityName ?? regionText"
          :location-name="form.locationName ?? ''"
          :point="currentPoint"
          @pick="applyMapPick"
          @open-region="openRegionPicker"
        />

        <!-- 2. 粘贴文本智能识别卡片 -->
        <view class="editor__card editor__smart-card">
          <button class="editor__smart-toggle" data-testid="address-smart-toggle" @click="smartOpen = !smartOpen">
            <view class="editor__smart-badge">
              <LineIcon :d="PASTE_ICON" :size="15" color="#ff6a00" :stroke-width="2" />
            </view>
            <view class="editor__smart-copy">
              <text class="editor__smart-title">智能粘贴填写</text>
              <text class="editor__smart-desc">粘贴收件人姓名、手机号、省市街道自动拆分填入</text>
            </view>
            <text class="editor__smart-link">{{ smartOpen ? '收起' : '粘贴识别' }}</text>
          </button>

          <view v-if="smartOpen" class="editor__smart-panel">
            <textarea
              class="editor__smart-textarea"
              data-testid="address-smart-input"
              :maxlength="240"
              :value="smartText"
              placeholder="试试粘贴或输入整段地址，例如：张伟 13800138000 山东省济南市历下区工业北路71号龙湖星耀广场 3号楼2单元501室"
              placeholder-class="editor__placeholder"
              @input="smartText = valueOf($event)"
            />
            <view class="editor__smart-footer">
              <text v-if="smartFeedback" class="editor__smart-feedback">{{ smartFeedback }}</text>
              <view class="editor__smart-btns">
                <button v-if="smartText" class="editor__smart-clear" @click="smartText = ''; smartFeedback = ''">
                  清空
                </button>
                <button class="editor__smart-run" data-testid="address-smart-parse" @click="runSmartParse">
                  智能识别
                </button>
              </view>
            </view>
          </view>
        </view>

        <!-- 3. 收货地址卡片（地区 + 小区街道 + 门牌号） -->
        <view class="editor__card">
          <view class="editor__section-head">
            <text class="editor__section-title">收货地址</text>
            <text v-if="currentPoint" class="editor__pin-pill">已关联地图标点</text>
          </view>

          <button class="editor__field editor__field--tap" data-testid="address-region" @click="openRegionPicker">
            <text class="editor__label">所在地区</text>
            <text :class="['editor__value', { 'editor__value--empty': !regionText }]">
              {{ regionText ?? '请选择省份 / 城市' }}
            </text>
            <LineIcon name="forward" :size="15" color="#91a0b4" :stroke-width="2" />
          </button>

          <view class="editor__field">
            <text class="editor__label">收货地址</text>
            <input
              class="editor__input"
              data-testid="address-detail"
              type="text"
              placeholder="小区、写字楼、学校或街道（上方地图选点自动带入）"
              placeholder-class="editor__placeholder"
              :maxlength="ADDRESS_DETAIL_MAX_LENGTH"
              :value="streetAddress"
              @focus="addressRevision++"
              @input="setStreetAddress(valueOf($event))"
            />
          </view>

          <view class="editor__field editor__field--last">
            <text class="editor__label">门牌号</text>
            <input
              class="editor__input"
              data-testid="address-house-no"
              type="text"
              placeholder="例：3号楼 2单元 501室（选填）"
              placeholder-class="editor__placeholder"
              :maxlength="40"
              :value="houseNo"
              @input="setHouseNo(valueOf($event))"
            />
          </view>

          <text v-if="detailTooLong" class="editor__field-warn">
            收货地址与门牌号合计最多 {{ ADDRESS_DETAIL_MAX_LENGTH }} 个字（当前 {{ composedDetail.length }} 字）
          </text>
        </view>

        <!-- 4. 收货人信息卡片 -->
        <view class="editor__card">
          <view class="editor__section-head">
            <text class="editor__section-title">收货人信息</text>
          </view>

          <view class="editor__field">
            <text class="editor__label">收货人</text>
            <input
              class="editor__input"
              data-testid="address-name"
              type="text"
              placeholder="请填写收货人姓名"
              placeholder-class="editor__placeholder"
              :maxlength="ADDRESS_NAME_MAX_LENGTH"
              :value="form.recipientName"
              @input="setField('recipientName', valueOf($event))"
            />
          </view>

          <view class="editor__field editor__field--last">
            <text class="editor__label">手机号</text>
            <input
              class="editor__input"
              data-testid="address-phone"
              type="number"
              placeholder="请填写 11 位手机号码"
              placeholder-class="editor__placeholder"
              :maxlength="11"
              :value="form.phone"
              @input="setField('phone', valueOf($event))"
            />
          </view>

          <text v-if="phoneInvalidHint" class="editor__field-warn">
            请输入以 13–19 开头的 11 位中国大陆手机号
          </text>
        </view>

        <!-- 5. 地址标签与默认设置卡片 -->
        <view class="editor__card editor__card--prefs">
          <view class="editor__field editor__field--tags">
            <text class="editor__label editor__label--tags">地址标签</text>
            <view class="editor__tag-col">
              <view class="editor__tags">
                <button
                  v-for="preset in ADDRESS_PRESET_TAGS"
                  :key="preset"
                  :class="['editor__tag-pill', { 'editor__tag-pill--active': form.tag === preset && !customTagOpen }]"
                  :data-testid="`address-tag-${preset}`"
                  @click="toggleTag(preset)"
                >
                  {{ preset }}
                </button>

                <button
                  v-if="form.tag && !(ADDRESS_PRESET_TAGS as readonly string[]).includes(form.tag) && !customTagOpen"
                  class="editor__tag-pill editor__tag-pill--active"
                  @click="openCustomTag"
                >
                  <text>{{ form.tag }}</text>
                  <text class="editor__tag-edit-dot">修改</text>
                </button>
                <button
                  v-else
                  :class="['editor__tag-pill', customTagOpen ? 'editor__tag-pill--active' : 'editor__tag-pill--add']"
                  @click="customTagOpen ? (customTagOpen = false) : openCustomTag()"
                >
                  {{ customTagOpen ? '自定义' : '＋ 自定义' }}
                </button>
              </view>

              <view v-if="customTagOpen" class="editor__custom-composer">
                <input
                  class="editor__custom-tag-input"
                  type="text"
                  placeholder="输入自定义标签，如：仓库、父母家"
                  placeholder-class="editor__placeholder"
                  :maxlength="ADDRESS_TAG_MAX_LENGTH"
                  :value="customTagInput"
                  @input="customTagInput = valueOf($event)"
                  @confirm="applyCustomTag"
                />
                <button class="editor__custom-tag-cancel" @click="customTagOpen = false">取消</button>
                <button
                  :class="['editor__custom-tag-btn', { 'editor__custom-tag-btn--off': !customTagInput.trim() && !form.tag }]"
                  @click="applyCustomTag"
                >
                  确定
                </button>
              </view>
            </view>
          </view>

          <view class="editor__field editor__field--last editor__field--switch">
            <view class="editor__switch-copy">
              <text class="editor__switch-title">设为默认收货地址</text>
              <text class="editor__switch-sub">
                {{ editingDefault ? '当前已是默认收货地址' : '开启后每次下单默认优先填入该地址' }}
              </text>
            </view>
            <button
              class="addresses__switch"
              data-testid="address-default"
              role="switch"
              :aria-checked="form.isDefault || editingDefault"
              :aria-disabled="editingDefault"
              @click="!editingDefault && (form = { ...form, isDefault: !form.isDefault })"
            >
              <view :class="['addresses__track', { 'addresses__track--on': form.isDefault || editingDefault }]">
                <view class="addresses__knob" />
              </view>
            </button>
          </view>
        </view>

        <text v-if="sheetError" class="addresses__error" data-testid="address-sheet-error">{{ sheetError }}</text>
      </view>

      <!-- 底部吸底保存栏 -->
      <view class="editor__bar">
        <button
          :class="['editor__save', { 'editor__save--off': !canSave }]"
          data-testid="address-save"
          :disabled="!canSave"
          @click="save"
        >
          {{ saving ? '正在保存…' : (selecting && sheet === 'add' ? '保存并使用' : '保存收货地址') }}
        </button>
      </view>
    </view>

    <!-- 省份 / 城市级联选择器 -->
    <RegionPickSheet
      v-if="sheet !== 'closed' && pickingRegion"
      :provinces="provinces"
      :city-code="form.cityCode || null"
      :current-city-code="currentOrDefaultCity(currentCityStore.currentCity)?.code ?? null"
      test-id="address"
      @close="pickingRegion = false"
      @confirm="pickCity"
    />
  </view>
</template>

<style scoped>
.addresses {
  display: flex;
  min-height: 100vh;
  flex-direction: column;
  color: #202c42;
  background: #f5f7fc;
}

button {
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  font-family: inherit;
  line-height: 1.2;
}

button::after {
  border: 0;
}

/* ==================== 列表态样式 ==================== */
.addresses__body {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 10px;
  padding: 12px 16px 20px;
}

.addresses__hint {
  display: flex;
  padding: 9px 12px;
  align-items: center;
  gap: 6px;
  border-radius: 12px;
  color: #536178;
  background: #fff0e3;
  font-size: 13px;
  line-height: 18px;
}

.addresses__note {
  padding: 4px 4px 0;
  color: #738096;
  font-size: 12px;
  line-height: 17px;
  text-align: center;
}

.addresses__card {
  display: flex;
  padding: 14px 4px 14px 14px;
  align-items: center;
  gap: 8px;
  border: 1.5px solid transparent;
  border-radius: 14px;
  background: #ffffff;
  box-shadow: var(--app-card-shadow);
}

.addresses__card--chosen {
  border-color: #ff6a00;
  background: #fffaf5;
}

.addresses__main {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  align-items: flex-start;
  gap: 5px;
  text-align: left;
}

.addresses__top-badges {
  display: flex;
  max-width: 100%;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.addresses__default {
  flex: none;
  padding: 1px 6px;
  border-radius: 5px;
  color: #ba470b;
  background: #fff0e3;
  font-size: 11px;
  font-weight: 600;
  line-height: 17px;
  white-space: nowrap;
}

.addresses__tag {
  flex: none;
  padding: 1px 7px;
  border-radius: 5px;
  font-size: 11px;
  font-weight: 600;
  line-height: 17px;
  white-space: nowrap;
}

.addresses__tag--home {
  color: #1d63c4;
  background: #eaf2ff;
}

.addresses__tag--work {
  color: #4f46e5;
  background: #eef0ff;
}

.addresses__tag--school {
  color: #11804a;
  background: #e4f7ed;
}

.addresses__tag--custom {
  color: #536178;
  background: #eef2f8;
}

.addresses__landmark {
  display: inline-flex;
  min-width: 0;
  align-items: center;
  gap: 3px;
}

.addresses__landmark-text {
  overflow: hidden;
  color: #202c42;
  font-size: 14px;
  font-weight: 700;
  line-height: 20px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.addresses__line {
  color: #202c42;
  font-size: 14px;
  font-weight: 500;
  line-height: 20px;
}

.addresses__name-line {
  display: flex;
  max-width: 100%;
  min-width: 0;
  align-items: center;
  gap: 8px;
}

.addresses__name {
  min-width: 0;
  overflow: hidden;
  color: #627187;
  font-size: 13px;
  line-height: 18px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.addresses__phone {
  flex: none;
  color: #627187;
  font-size: 13px;
  white-space: nowrap;
}

.addresses__edit {
  display: flex;
  min-width: 56px;
  min-height: 44px;
  flex: none;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  padding: 0 8px;
  border-left: 1px solid #f0f1f3;
  color: #536178;
  font-size: 13px;
}

.addresses__empty {
  display: flex;
  padding: 36px 24px;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  border-radius: 16px;
  background: #ffffff;
  text-align: center;
  box-shadow: var(--app-card-shadow);
}

.addresses__empty-icon {
  display: flex;
  width: 56px;
  height: 56px;
  margin-bottom: 4px;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: #fff2e6;
}

.addresses__empty-title {
  color: #202c42;
  font-size: 15px;
  font-weight: 600;
}

.addresses__empty-sub {
  color: #738096;
  font-size: 13px;
  line-height: 19px;
}

.addresses__skeleton {
  height: 112px;
  border-radius: 14px;
  background: linear-gradient(90deg, #edf0f3 25%, #f7f8fa 37%, #edf0f3 63%);
}

.addresses__state {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
}

.addresses__state-title {
  font-size: 16px;
  font-weight: 700;
}

.addresses__state-button {
  display: inline-flex;
  min-width: 120px;
  height: 40px;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
  color: #ffffff;
  background: #ff6a00;
  font-size: 15px;
}

.addresses__bar,
.editor__bar {
  position: sticky;
  bottom: 0;
  z-index: 20;
  padding: 10px 16px calc(20px + env(safe-area-inset-bottom));
  border-top: 1px solid #e5ebf3;
  background: #ffffff;
  box-shadow: var(--app-bar-shadow);
}

.addresses__wx-import {
  display: flex;
  width: 100%;
  height: 44px;
  margin-bottom: 8px;
  align-items: center;
  justify-content: center;
  border: 1px solid #07c160;
  border-radius: 999px;
  color: #06a350;
  background: #ffffff;
  font-size: 15px;
  font-weight: 500;
}

.addresses__add,
.editor__save {
  display: flex;
  width: 100%;
  height: 46px;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
  color: #ffffff;
  background: linear-gradient(135deg, #ff7a18 0%, #ff5e00 100%);
  font-size: 16px;
  font-weight: 600;
  box-shadow: var(--app-primary-shadow);
}

.addresses__add--off,
.addresses__add[disabled],
.editor__save--off,
.editor__save[disabled] {
  color: #91a0b4;
  background: #e9edf3;
  box-shadow: none;
}

/* ==================== 全屏编辑态样式 ==================== */
.editor {
  display: flex;
  min-height: 100vh;
  flex-direction: column;
  background: #f5f7fc;
}

.editor__head-delete {
  display: inline-flex;
  min-width: 44px;
  height: 36px;
  padding: 0 8px;
  align-items: center;
  justify-content: center;
  color: #d64f67;
  font-size: 14px;
  font-weight: 500;
}

.editor__scroll {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 12px;
  padding: 12px 14px 20px;
}

.editor__delete-ask {
  display: flex;
  padding: 10px 12px;
  align-items: center;
  gap: 8px;
  border: 1px solid #ffd5dc;
  border-radius: 12px;
  background: #fff5f7;
}

.editor__delete-text {
  min-width: 0;
  flex: 1;
  color: #202c42;
  font-size: 13px;
  font-weight: 500;
}

.editor__keep,
.editor__delete-confirm {
  display: inline-flex;
  height: 34px;
  flex: none;
  padding: 0 12px;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
  font-size: 13px;
  white-space: nowrap;
  box-sizing: border-box;
}

.editor__keep {
  border: 1px solid #c9d3e1;
  color: #202c42;
  background: #ffffff;
}

.editor__delete-confirm {
  color: #ffffff;
  background: #d64f67;
}

.editor__card {
  display: flex;
  padding: 4px 14px;
  flex-direction: column;
  border-radius: 16px;
  background: #ffffff;
  box-shadow: 0 2px 10px rgba(32, 44, 66, 0.04);
}

.editor__section-head {
  display: flex;
  padding: 10px 0 4px;
  align-items: center;
  justify-content: space-between;
}

.editor__section-title {
  color: #202c42;
  font-size: 14px;
  font-weight: 700;
}

.editor__pin-pill {
  padding: 2px 8px;
  border-radius: 999px;
  color: #11804a;
  background: #e4f7ed;
  font-size: 11px;
  font-weight: 600;
}

.editor__smart-card {
  padding: 0;
  overflow: hidden;
}

.editor__smart-toggle {
  display: flex;
  width: 100%;
  min-height: 54px;
  padding: 10px 14px;
  align-items: center;
  gap: 10px;
  text-align: left;
  box-sizing: border-box;
}

.editor__smart-badge {
  display: flex;
  width: 32px;
  height: 32px;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  border-radius: 10px;
  background: #fff2e6;
}

.editor__smart-copy {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 2px;
}

.editor__smart-title {
  color: #202c42;
  font-size: 14px;
  font-weight: 600;
}

.editor__smart-desc {
  overflow: hidden;
  color: #738096;
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.editor__smart-link {
  flex-shrink: 0;
  padding: 5px 10px;
  border-radius: 999px;
  color: #ba470b;
  background: #fff2e6;
  font-size: 12px;
  font-weight: 600;
}

.editor__smart-panel {
  display: flex;
  padding: 0 14px 12px;
  flex-direction: column;
  gap: 8px;
}

.editor__smart-textarea {
  width: 100%;
  height: 76px;
  padding: 10px 12px;
  border: 1px solid #e4ebf4;
  border-radius: 12px;
  color: #202c42;
  background: #f7f9fc;
  font-size: 13px;
  line-height: 19px;
  box-sizing: border-box;
}

.editor__smart-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.editor__smart-feedback {
  min-width: 0;
  flex: 1;
  color: #11804a;
  font-size: 12px;
}

.editor__smart-btns {
  display: flex;
  margin-left: auto;
  align-items: center;
  gap: 8px;
}

.editor__smart-clear {
  display: inline-flex;
  height: 32px;
  padding: 0 12px;
  align-items: center;
  justify-content: center;
  border: 1px solid #d5deeb;
  border-radius: 999px;
  color: #536178;
  font-size: 12px;
  white-space: nowrap;
}

.editor__smart-run {
  display: inline-flex;
  height: 32px;
  padding: 0 14px;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
  color: #ffffff;
  background: #ff6a00;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
}

.editor__field {
  display: flex;
  width: 100%;
  min-height: 50px;
  align-items: center;
  gap: 12px;
  border-bottom: 1px solid #f0f3f8;
  text-align: left;
  box-sizing: border-box;
}

.editor__field--last {
  border-bottom: 0;
}

.editor__card--prefs {
  padding: 6px 16px;
}

.editor__field--tags {
  padding: 12px 0;
  align-items: flex-start;
}

.editor__label--tags {
  padding-top: 6px;
}

.editor__tag-col {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 10px;
}

.editor__field--switch {
  padding: 14px 0 12px;
}

.editor__label {
  width: 68px;
  flex: none;
  color: #536178;
  font-size: 14px;
  font-weight: 500;
  line-height: 20px;
  white-space: nowrap;
}

.editor__input {
  min-width: 0;
  height: 44px;
  flex: 1;
  color: #202c42;
  font-size: 15px;
}

.editor__placeholder {
  color: #97a3b6;
}

.editor__value {
  min-width: 0;
  flex: 1;
  color: #202c42;
  font-size: 15px;
  font-weight: 500;
  line-height: 21px;
}

.editor__value--empty {
  color: #97a3b6;
  font-weight: 400;
}

.editor__field-warn {
  padding: 4px 0 10px;
  color: #d64f67;
  font-size: 12px;
  line-height: 17px;
}

.editor__tags {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.editor__tag-pill {
  display: inline-flex;
  min-width: 56px;
  height: 32px;
  padding: 0 14px;
  align-items: center;
  justify-content: center;
  gap: 4px;
  border: 1px solid #e2e8f2;
  border-radius: 999px;
  color: #536178;
  background: #f6f8fc;
  font-size: 13px;
  white-space: nowrap;
  transition: all 0.16s ease;
  box-sizing: border-box;
}

.editor__tag-pill--active {
  border-color: #ff6a00;
  color: #ba470b;
  background: #fff2e6;
  font-weight: 600;
}

.editor__tag-pill--add {
  border-color: #d3dce9;
  border-style: dashed;
  color: #627187;
  background: #ffffff;
}

.editor__tag-edit-dot {
  margin-left: 2px;
  color: #ff6a00;
  font-size: 11px;
  font-weight: 500;
}

.editor__custom-composer {
  display: flex;
  width: 100%;
  height: 38px;
  padding: 0 4px 0 14px;
  align-items: center;
  gap: 4px;
  border: 1px solid #ffcca8;
  border-radius: 999px;
  background: #fffaf5;
  box-sizing: border-box;
}

.editor__custom-tag-input {
  min-width: 0;
  height: 34px;
  flex: 1;
  border: 0;
  color: #202c42;
  background: transparent;
  font-size: 13px;
}

.editor__custom-tag-cancel {
  display: inline-flex;
  height: 30px;
  padding: 0 10px;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
  color: #627187;
  font-size: 12.5px;
  white-space: nowrap;
}

.editor__custom-tag-btn {
  display: inline-flex;
  height: 30px;
  padding: 0 14px;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
  color: #ffffff;
  background: linear-gradient(135deg, #ff7a18 0%, #ff5e00 100%);
  font-size: 12.5px;
  font-weight: 600;
  white-space: nowrap;
  box-shadow: 0 2px 6px rgba(255, 106, 0, 0.22);
}

.editor__custom-tag-btn--off {
  color: #91a0b4;
  background: #e9edf3;
  box-shadow: none;
}

.editor__switch-copy {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 3px;
}

.editor__switch-title {
  color: #202c42;
  font-size: 14.5px;
  font-weight: 600;
  line-height: 20px;
}

.editor__switch-sub {
  color: #8492a6;
  font-size: 12px;
  line-height: 17px;
}

.addresses__switch {
  display: flex;
  width: 56px;
  height: 44px;
  flex: none;
  align-items: center;
  justify-content: flex-end;
}

.addresses__track {
  display: flex;
  width: 48px;
  height: 28px;
  padding: 3px;
  align-items: center;
  justify-content: flex-start;
  border-radius: 999px;
  background: #d0d8e4;
  transition: background-color 0.2s ease;
  box-sizing: border-box;
}

.addresses__track--on {
  justify-content: flex-end;
  background: #ff6a00;
}

.addresses__knob {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: #ffffff;
  box-shadow: 0 1px 4px rgba(20, 30, 48, 0.22);
}

.addresses__error {
  padding: 0 4px;
  color: #d64f67;
  font-size: 13px;
  line-height: 18px;
}
</style>
