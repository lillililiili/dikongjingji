<script setup lang="ts">
import { computed, ref } from 'vue'

import { useRootTabBadgeStore } from '@/app-shell/state/root-tab-badges'
import IconTile from '@/shared/ui/IconTile.vue'
import LineIcon from '@/shared/ui/LineIcon.vue'
import { iconTileToneAt } from '@/shared/ui/icon-tile-tones'

import {
  MINE_ENTRY_ICONS,
  MINE_GEAR_ICON,
  MINE_ORDER_STAGES,
  formatMineBadge,
  formatMineCity,
  formatMineSubline,
  type MineOrderStage,
  type PlatformMineViewState,
} from './platform-mine'

const props = defineProps<{
  state: PlatformMineViewState
  settingsEnabled: boolean
  // Goods orders exist (trade module, preview builds): 待付款 is their way in from here.
  goodsOrdersEntry?: boolean
}>()

const emit = defineEmits<{
  retry: []
  login: []
  messages: []
  settings: []
  editProfile: []
  logout: []
  selectStage: [stage: MineOrderStage]
  viewAllOrders: []
  openEnrollment: []
  openAcceptance: []
  selectLink: [code: string]
  switchIdentity: []
}>()

const content = computed(() => (props.state.kind === 'ready' ? props.state.content : undefined))
const signedIn = computed(() => Boolean(content.value?.user))
const inboxStore = useRootTabBadgeStore()
const unread = computed(() => signedIn.value ? inboxStore.messageUnread : 0)
const failedAvatar = ref('')
const assistance = new Set(['HELP', 'SUPPORT', 'ABOUT'])
const tools = computed(() => content.value?.linkRows.filter(row => !assistance.has(row.code)) ?? [])
const help = computed(() => content.value?.linkRows.filter(row => assistance.has(row.code)) ?? [])

// Keep the existing tile colours for 我的记录 across account states.
const joinToneOffset = computed(() => {
  if (!signedIn.value) return 1
  return content.value?.enrollmentCard ? 3 : 2
})

const CHEVRON = 'M9 5l7 7-7 7'
const PERSON = 'M12 12a4 4 0 1 0 0-8a4 4 0 1 0 0 8zM4 21c1-4 4-6 8-6s7 2 8 6'
const QR = 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 14h2M14 18h2v2M18 18h2v2'
const BUILDING = 'M4 20V8l6-4v16M10 20h10V10l-10-2M14 13h2M14 16h2'

const stageCount = (code: MineOrderStage): number | undefined =>
  signedIn.value ? content.value?.orderCounts[code] : undefined
</script>

<template>
  <view class="platform-mine">
    <view v-if="props.state.kind === 'loading'" class="platform-mine__state">
      <view class="platform-mine__skeleton platform-mine__skeleton--profile" />
      <view class="platform-mine__skeleton platform-mine__skeleton--status" />
    </view>

    <view v-else-if="props.state.kind === 'error'" class="platform-mine__state">
      <text class="platform-mine__state-title">{{ props.state.message }}</text>
      <button class="platform-mine__retry" @click="emit('retry')">重新加载</button>
    </view>

    <template v-else-if="content">
      <view :class="['platform-mine__scroll', { 'platform-mine__scroll--guest': !signedIn }]">
        <view class="platform-mine__profile" data-testid="mine-profile">
          <template v-if="content.user">
            <view v-if="content.user.enterpriseIdentity" class="platform-mine__identity" data-testid="mine-enterprise-identity">
              <view class="platform-mine__avatar">
                <LineIcon class="platform-mine__avatar-icon" :d="BUILDING" :size="28" color="#a94c26" />
                <view class="platform-mine__avatar-shine" />
              </view>
              <view class="platform-mine__identity-copy">
                <text class="platform-mine__name">{{ content.user.enterpriseIdentity.name }}</text>
                <text class="platform-mine__location">{{ content.user.enterpriseIdentity.roleLabel }}</text>
              </view>
            </view>
            <view v-else class="platform-mine__identity" role="button" aria-label="修改头像和个人资料" @click="emit('editProfile')">
              <view class="platform-mine__avatar">
                <image
                  v-if="content.user.avatarUrl && content.user.avatarUrl !== failedAvatar"
                  class="platform-mine__avatar-image"
                  :src="content.user.avatarUrl"
                  mode="aspectFill"
                  @error="failedAvatar = content.user?.avatarUrl || ''"
                />
                <LineIcon v-else class="platform-mine__avatar-icon" :d="PERSON" :size="28" color="#a94c26" />
                <view class="platform-mine__avatar-shine" />
              </view>
              <view class="platform-mine__identity-copy">
                <view class="platform-mine__name-line">
                  <text class="platform-mine__name">{{ content.user.displayName }}</text>
                  <text v-if="content.user.levelName" class="platform-mine__level">{{ content.user.levelName }}</text>
                </view>
                <text v-if="content.user.maskedPhone" class="platform-mine__location" data-testid="mine-phone-line" :aria-label="formatMineSubline(content.user)"><text class="platform-mine__detail-part">{{ content.user.maskedPhone }} ·</text> <text class="platform-mine__detail-part">{{ formatMineCity(content.user.locationText) }}</text></text>
                <text v-else class="platform-mine__location">
                  <text v-if="content.user.certificationLabel" class="platform-mine__certification">{{ content.user.certificationLabel }} · </text>{{ formatMineCity(content.user.locationText) }}
                </text>
              </view>
            </view>
          </template>
          <button v-else class="platform-mine__identity" data-testid="mine-login" @click="emit('login')">
            <IconTile tone="blue" :d="PERSON" :size="50" :icon-size="26" />
            <view class="platform-mine__identity-copy">
              <view class="platform-mine__name-line">
                <text class="platform-mine__name">登录 / 注册</text>
                <LineIcon :d="CHEVRON" :size="16" />
              </view>
              <text class="platform-mine__location">登录后查看订单和服务进度</text>
            </view>
          </button>

          <view class="platform-mine__profile-actions">
            <button class="platform-mine__icon-button" data-testid="mine-messages"
              :aria-label="unread ? `消息，${unread} 条未读` : '消息'" @click="emit('messages')">
              <LineIcon name="bell" :size="22" color="#25384e" />
              <text v-if="unread" class="platform-mine__unread">{{ formatMineBadge(unread) }}</text>
            </button>
            <button v-if="signedIn && settingsEnabled" class="platform-mine__icon-button" data-testid="mine-settings" aria-label="设置" @click="emit('settings')">
              <LineIcon :d="MINE_GEAR_ICON" :size="20" color="#25384e" />
            </button>
            <button v-else-if="signedIn" class="platform-mine__logout" @click="emit('logout')">退出登录</button>
          </view>

          <view v-if="content.user && (!content.user.enterpriseIdentity || content.user.switchLabel)" class="platform-mine__user-actions">
            <button v-if="!content.user.enterpriseIdentity" data-testid="mine-edit-profile" @click="emit('editProfile')">
              <LineIcon name="edit" :size="18" color="#42536b" />
              编辑资料
            </button>
            <button v-if="content.user.switchLabel" data-testid="mine-switch-identity" @click="emit('switchIdentity')">
              <LineIcon name="swap" :size="19" color="#42536b" />
              {{ content.user.switchLabel }}
            </button>
          </view>
        </view>

        <view class="platform-mine__status-card">
          <view class="platform-mine__status-head">
            <text class="platform-mine__status-heading">我的订单</text>
            <button class="platform-mine__view-all" data-testid="mine-orders-all" @click="emit('viewAllOrders')">全部订单 ›</button>
          </view>
          <view class="platform-mine__status-row">
            <button
              v-for="item in MINE_ORDER_STAGES"
              :key="item.code"
              class="platform-mine__status-item"
              :data-testid="props.goodsOrdersEntry && item.code === 'TO_PAY' ? 'mine-goods-orders' : `mine-order-${item.code.toLowerCase()}`"
              :aria-label="item.label"
              @click="emit('selectStage', item.code)"
            >
              <view class="platform-mine__status-icon">
                <LineIcon :d="item.d" :size="24" color="#202c42" :stroke-width="1.6" />
                <!-- A badge only where an existing API gives a number and there is something to do. -->
                <text v-if="(stageCount(item.code) ?? 0) > 0" class="platform-mine__status-count">
                  {{ formatMineBadge(stageCount(item.code) ?? 0) }}
                </text>
              </view>
              <text class="platform-mine__status-label">{{ item.label }}</text>
            </button>
          </view>
        </view>

        <!-- Current items (board Mine): an enrolment to attend with its code, a report to accept. -->
        <view v-if="signedIn && content.enrollmentCard" class="platform-mine__todo platform-mine__todo--row" data-testid="mine-todo-enrollment">
          <button class="platform-mine__todo-copy" @click="emit('openEnrollment')">
            <text class="platform-mine__todo-tag platform-mine__todo-tag--green">报名成功 · 待参加</text>
            <text class="platform-mine__todo-title">{{ content.enrollmentCard.title }}</text>
            <text class="platform-mine__todo-meta">{{ content.enrollmentCard.meta }}</text>
          </button>
          <button
            class="platform-mine__todo-code"
            data-testid="mine-todo-ticket"
            aria-label="出示核销码"
            @click="emit('openEnrollment')"
          >
            <IconTile tone="orange" :size="60">
              <view class="platform-mine__todo-code-inner">
                <LineIcon :d="QR" :size="28" color="#CE681D" :stroke-width="1.6" />
                <text class="platform-mine__todo-code-text">核销码</text>
              </view>
            </IconTile>
          </button>
        </view>

        <view
          v-if="signedIn && content.acceptanceCard"
          class="platform-mine__todo platform-mine__order"
          data-testid="mine-todo-acceptance"
          @click="emit('openAcceptance')"
        >
          <text class="platform-mine__todo-tag platform-mine__todo-tag--orange">服务订单 · 待验收</text>
          <text class="platform-mine__todo-title platform-mine__order-title">{{ content.acceptanceCard.title }}</text>
          <view class="platform-mine__todo-foot">
            <text class="platform-mine__todo-meta">{{ content.acceptanceCard.meta }}</text>
            <text class="platform-mine__todo-action">去验收</text>
          </view>
        </view>

        <view v-if="content.joinEntries.length" class="platform-mine__joins" data-testid="mine-joins">
          <text class="platform-mine__joins-title">我的记录</text>
          <view class="platform-mine__joins-grid">
            <button
              v-for="(entry, index) in content.joinEntries"
              :key="entry.code"
              class="platform-mine__join"
              :data-testid="`mine-link-${entry.code.toLowerCase()}`"
              @click="emit('selectLink', entry.code)"
            >
              <IconTile :tone="iconTileToneAt(joinToneOffset + index)" :d="MINE_ENTRY_ICONS[entry.code]" :size="40" :icon-size="22" />
              <text class="platform-mine__join-title">{{ entry.title }}</text>
            </button>
          </view>
        </view>

        <view v-if="tools.length" class="platform-mine__rows">
          <text class="platform-mine__tools-title">常用工具</text>
          <button
            v-for="entry in tools"
            :key="entry.code"
            class="platform-mine__link-row"
            :data-testid="`mine-link-${entry.code.toLowerCase()}`"
            @click="emit('selectLink', entry.code)"
          >
            <LineIcon :d="MINE_ENTRY_ICONS[entry.code]" :size="20" color="#536178" />
            <text class="platform-mine__link-title">{{ entry.title }}</text>
            <text v-if="entry.valueText" class="platform-mine__link-value" :data-testid="`mine-link-value-${entry.code.toLowerCase()}`">{{ entry.valueText }}</text>
            <LineIcon :d="CHEVRON" :size="14" color="#91a0b4" :stroke-width="2" />
          </button>
        </view>
        <view v-if="help.length" class="platform-mine__help">
          <button
            v-for="entry in help"
            :key="entry.code"
            :data-testid="`mine-link-${entry.code.toLowerCase()}`"
            @click="emit('selectLink', entry.code)"
          >
            <LineIcon :d="MINE_ENTRY_ICONS[entry.code]" :size="18" color="#536178" />
            <text>{{ entry.title }}</text>
          </button>
        </view>
      </view>
    </template>
  </view>
</template>

<style scoped>
.platform-mine {
  min-height: 100vh;
  color: #202c42;
  background: #f5f7fc;
  font-family: 'PingFang SC', 'Noto Sans SC', 'Microsoft YaHei', sans-serif;
}

button {
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: inherit;
  font-family: inherit;
  line-height: 1.2;
  text-align: left;
}

button::after {
  border: 0;
}

.platform-mine__scroll {
  display: flex;
  padding: calc(var(--status-bar-height, 0px) + 14px) 16px var(--app-root-tabbar-content-offset);
  flex-direction: column;
  gap: 8px;
}

.platform-mine__profile {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  column-gap: 6px;
  overflow: hidden;
  border-radius: 18px;
  background: linear-gradient(115deg, #ffeddc, #fff5f1 31%, #f0efff 67%, #e0f2ff);
  box-shadow: var(--app-card-shadow);
}

.platform-mine__identity {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 12px;
  padding: 17px 0 17px 16px;
}

.platform-mine__profile-actions {
  display: flex;
  gap: 2px;
  align-items: center;
  padding-right: 10px;
}

.platform-mine__icon-button {
  position: relative;
  display: flex;
  width: 44px;
  height: 44px;
  align-items: center;
  justify-content: center;
  overflow: visible;
  border: 4px solid transparent;
  border-radius: 50%;
  background: rgba(255, 255, 255, .78) padding-box;
}

.platform-mine__icon-button:active {
  background-color: #fff;
}

.platform-mine__unread {
  position: absolute;
  top: -4px;
  right: -4px;
  min-width: 18px;
  padding: 0 4px;
  border: 1.5px solid #fff;
  border-radius: 10px;
  background: #ff5900;
  color: #fff;
  font-size: 11px;
  font-weight: 600;
  line-height: 16px;
  text-align: center;
  box-sizing: border-box;
}

.platform-mine__logout {
  min-height: 44px;
  padding: 0 4px;
  color: #48566c;
  font-size: 13px;
}

.platform-mine__avatar {
  position: relative;
  display: flex;
  width: 52px;
  height: 52px;
  flex: none;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  border: 3px solid #fff;
  border-radius: 16px;
  background: linear-gradient(140deg, #ffe0b5, #ffc5b0);
  box-shadow: 0 4px 12px rgba(182, 86, 37, 0.13);
  transform: rotate(-3deg);
  box-sizing: border-box;
}

.platform-mine__avatar-image {
  width: 100%;
  height: 100%;
  transform: rotate(3deg);
}

.platform-mine__avatar-icon {
  transform: rotate(3deg);
}

.platform-mine__avatar-shine {
  position: absolute;
  top: 3px;
  right: 3px;
  width: 7px;
  height: 7px;
  border-radius: 3px;
  background: rgba(255, 255, 255, 0.72);
}

.platform-mine__identity-copy {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 4px;
}

.platform-mine__name-line {
  display: flex;
  min-width: 0;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px 8px;
}

.platform-mine__name {
  display: -webkit-box;
  overflow: hidden;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  font-size: 19px;
  font-weight: 700;
  line-height: 1.37;
  overflow-wrap: anywhere;
}

.platform-mine__level {
  padding: 0 6px;
  border: 1px solid #c9d3e1;
  border-radius: 999px;
  color: #536178;
  font-size: 11px;
  line-height: 16px;
}

.platform-mine__location,
.platform-mine__certification {
  color: #627187;
  font-size: 12px;
  line-height: 1.42;
  overflow-wrap: anywhere;
}

.platform-mine__detail-part {
  display: inline-block;
  max-width: 100%;
  vertical-align: top;
}

.platform-mine__user-actions {
  display: flex;
  grid-column: 1 / -1;
  background: rgba(255, 255, 255, .46);
  border-top: 1px solid rgba(255, 255, 255, .85);
}

.platform-mine__user-actions button {
  position: relative;
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 44px;
  color: #293b52;
  font-size: 13px;
  font-weight: 500;
}

.platform-mine__user-actions button + button::before {
  position: absolute;
  left: 0;
  width: 1px;
  height: 15px;
  background: rgba(65, 83, 111, .18);
  content: '';
}

.platform-mine__user-actions button:active {
  background: rgba(255, 255, 255, .5);
}

@media (max-width: 360px) {
  .platform-mine__identity { gap: 8px; padding: 16px 0 16px 12px; }
  .platform-mine__avatar { width: 44px; height: 44px; }
  .platform-mine__name { font-size: 16px; }
  .platform-mine__profile-actions { gap: 0; padding-right: 6px; }
}

/* 我的订单 */
.platform-mine__status-card {
  display: flex;
  padding: 10px 8px 6px;
  flex-direction: column;
  gap: 8px;
  border-radius: 14px;
  background: #fff;
  box-shadow: var(--app-card-shadow);
}

.platform-mine__scroll--guest .platform-mine__status-card {
  padding-bottom: 8px;
}

.platform-mine__status-head {
  display: flex;
  padding: 0 8px;
  align-items: center;
  justify-content: space-between;
}

.platform-mine__status-heading,
.platform-mine__joins-title {
  font-size: 17px;
  font-weight: 700;
  line-height: 22px;
}

.platform-mine__view-all {
  display: flex;
  min-height: 44px;
  margin: -6px -8px;
  padding: 0 8px;
  align-items: center;
  color: #627187;
  font-size: 13px;
}

.platform-mine__status-row {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
}

.platform-mine__status-item {
  display: flex;
  min-width: 0;
  min-height: 48px;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  overflow: visible;
}

.platform-mine__status-icon {
  position: relative;
  display: flex;
}

.platform-mine__status-count {
  position: absolute;
  top: -4px;
  left: 50%;
  min-width: 16px;
  height: 16px;
  margin-left: 6px;
  padding: 0 4px;
  border-radius: 8px;
  color: #fff;
  background: #ff5200;
  font-size: 11px;
  line-height: 16px;
  text-align: center;
  box-sizing: border-box;
}

.platform-mine__status-label {
  font-size: 12px;
  line-height: 17px;
  white-space: nowrap;
}

/* Current items */
.platform-mine__todo {
  display: flex;
  padding: 12px 14px;
  flex-direction: column;
  gap: 4px;
  border-radius: 14px;
  background: #fff;
  box-shadow: var(--app-card-shadow);
}

.platform-mine__todo--row {
  flex-direction: row;
  align-items: center;
  gap: 12px;
}

.platform-mine__todo-copy {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 4px;
}

.platform-mine__todo-tag {
  font-size: 12px;
  line-height: 17px;
}

.platform-mine__todo-tag--green {
  color: #11804a;
}

.platform-mine__todo-tag--orange {
  color: #ba470b;
}

.platform-mine__todo-title {
  overflow: hidden;
  font-size: 15px;
  font-weight: 700;
  line-height: 21px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.platform-mine__todo-meta {
  min-width: 0;
  overflow: hidden;
  color: #627187;
  font-size: 12px;
  line-height: 17px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.platform-mine__todo-code {
  flex: none;
}

.platform-mine__todo-code-inner {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
}

.platform-mine__todo-code-text {
  color: #536178;
  font-size: 11px;
  line-height: 14px;
}

.platform-mine__todo-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.platform-mine__todo-action {
  display: flex;
  min-height: 36px;
  flex: none;
  padding: 0 14px;
  align-items: center;
  border-radius: 999px;
  color: #fff;
  background: #ff6a00;
  box-shadow: var(--app-primary-shadow);
  font-size: 13px;
}

/* 我的参与 */
.platform-mine__joins {
  display: flex;
  padding: 10px 8px 8px;
  flex-direction: column;
  gap: 8px;
  border-radius: 14px;
  background: #fff;
  box-shadow: var(--app-card-shadow);
}

.platform-mine__joins-title {
  padding: 0 8px;
}

.platform-mine__joins-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
}

.platform-mine__join {
  display: flex;
  min-width: 0;
  flex-direction: column;
  align-items: center;
  gap: 4px;
}

.platform-mine__join-title {
  font-size: 13px;
  line-height: 18px;
  white-space: nowrap;
}

/* Rows */
.platform-mine__tools-title {
  padding: 12px 16px 4px;
  font-size: 17px;
  line-height: 22px;
  font-weight: 700;
}

.platform-mine__help {
  display: flex;
  border-radius: 14px;
  background: #fff;
  box-shadow: var(--app-card-shadow);
}

.platform-mine__help button {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 46px;
  color: #47546a;
  font-size: 14px;
}

.platform-mine__help button + button {
  border-left: 1px solid #f0f1f3;
}

.platform-mine__rows {
  display: flex;
  flex-direction: column;
  border-radius: 14px;
  background: #fff;
  box-shadow: var(--app-card-shadow);
}

.platform-mine__link-row {
  display: flex;
  width: 100%;
  min-height: 44px;
  padding: 0 14px;
  align-items: center;
  gap: 12px;
  border-bottom: 1px solid #f0f1f3;
  box-sizing: border-box;
}

.platform-mine__link-row:last-child {
  border-bottom-color: transparent;
}

.platform-mine__link-title {
  flex: 1;
  font-size: 15px;
}

.platform-mine__link-value {
  min-width: 0;
  max-width: 58%;
  overflow: hidden;
  color: #627187;
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* Loading and error */
.platform-mine__state {
  display: flex;
  min-height: 100vh;
  padding: calc(var(--status-bar-height) + 16px) 16px;
  flex-direction: column;
  gap: 10px;
  box-sizing: border-box;
}

.platform-mine__state-title {
  margin-top: 40vh;
  color: #536178;
  font-size: 15px;
  text-align: center;
}

.platform-mine__retry {
  align-self: center;
  height: 40px;
  padding: 0 24px;
  border-radius: 999px;
  color: #fff;
  background: #ff6a00;
  font-size: 14px;
  line-height: 40px;
}

.platform-mine__skeleton {
  border-radius: 14px;
  background: #eef2f8;
}

.platform-mine__skeleton--profile {
  height: 131px;
  border-radius: 18px;
}

.platform-mine__skeleton--status {
  height: 100px;
}
@media (max-width: 355px) {
  .platform-mine__status-label { font-size: 11px; }
  .platform-mine__join-title { font-size: 12px; }
  .platform-mine__link-value { max-width: 48%; }
}
</style>
