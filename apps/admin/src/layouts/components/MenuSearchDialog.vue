<script setup lang="ts">
import type { InputInstance } from 'element-plus'
import { ArrowRight, Search } from '@element-plus/icons-vue'
import { computed, nextTick, ref, watch } from 'vue'
import { useRouter } from 'vue-router'

import type { MenuGroupView } from '@/core/navigation/module'
import { crewEnabled } from '@/core/release/external-services'

const props = defineProps<{
  open: boolean
  groups: readonly MenuGroupView[]
}>()

const emit = defineEmits<{
  close: []
}>()

const router = useRouter()
const keyword = ref('')
const activeIndex = ref(0)
const resultList = ref<HTMLUListElement>()

const searchBox = ref<InputInstance>()
// Alias only existing entries in the current role's menu. Never add a route based on a keyword.
const aliases: Record<string, string[]> = {
  '/home-carousel': ['首页轮播', '轮播管理', '轮播草稿', '推荐页管理', '首页推荐', '固定首图', '首页首图', '置顶', '取消置顶'],
  '/catalog/products': ['本地好物', '商品与课程'],
  '/content': ['知识与视频', '行业聚焦', '资讯', '发现内容', '发布视频'],
  '/content/circle': ['飞手圈', '帖子审核', '圈内举报', '飞行圈分类', '飞行圈用户'],
  '/partners/requests': ['合作中心', '合作申请跟进', '合作初审'],
  '/partners/resources': ['合作中心', '合作资源管理'],
  '/feedback': ['用户反馈'],
  '/societies': ['会员服务', '学会领导', '理事单位', '会员单位', '个人会员'],
  '/activities': ['赛事研学', '场馆与活动'],
  '/venues': ['体验场馆', '场馆与活动'],
  '/pro-services': ['专业服务', '巡检与服务'],
  '/workbench/pro-services': ['专业服务'],
  '/workbench/demands': crewEnabled ? ['主飞手', '作业邀请', '飞手协调', '换人'] : [],
  '/workbench/mall-orders': ['商城订单'],
  '/workbench/mall-inquiries': ['采购询价'],
  '/workbench/venues': ['体验场馆', '活动与场馆'],
  '/workbench/activities': ['活动与场馆'],
}
const candidates = computed(() => {
  const q = keyword.value.trim().toLowerCase()
  const all = props.groups.flatMap((group) =>
    group.items.map((item) => ({
      path: item.path,
      title: item.title,
      groupTitle: group.title,
      icon: item.icon,
    })),
  )
  if (!q) return all
  return all.filter(
    (item) =>
      item.title.toLowerCase().includes(q)
      || item.groupTitle.toLowerCase().includes(q)
      || item.path.toLowerCase().includes(q)
      || aliases[item.path]?.some(alias => alias.includes(q)),
  )
})

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      keyword.value = ''
      activeIndex.value = 0
    }
  },
)

watch(keyword, () => {
  activeIndex.value = 0
})

function select(path: string): void {
  emit('close')
  void router.push(path)
}

function onKeydown(event: Event): void {
  if (!(event instanceof KeyboardEvent) || event.isComposing) return
  const count = candidates.value.length
  if (count === 0) return
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    activeIndex.value = (activeIndex.value + (event.key === 'ArrowDown' ? 1 : count - 1)) % count
    void nextTick(() => resultList.value?.children[activeIndex.value]?.scrollIntoView({ block: 'nearest' }))
  } else if (event.key === 'Enter') {
    event.preventDefault()
    const target = candidates.value[activeIndex.value]
    if (target) select(target.path)
  }
}
</script>

<template>
  <el-dialog
    :model-value="open"
    title="找功能"
    width="520px"
    append-to-body
    @opened="searchBox?.focus()"
    @close="emit('close')"
  >
    <div class="menu-search">
      <el-input
        v-model="keyword"
        size="large"
        clearable
        ref="searchBox"
        placeholder="搜索功能、菜单或路径"
        aria-label="搜索菜单"
        @keydown="onKeydown"
        :prefix-icon="Search"
      />

      <ul v-if="candidates.length > 0" ref="resultList" class="menu-search__list">
        <li v-for="(item, idx) in candidates" :key="item.path">
          <button
            type="button"
            :class="['menu-search__item', { 'is-selected': idx === activeIndex }]"
            @mouseenter="activeIndex = idx"
            @click="select(item.path)"
          >
            <span class="menu-search__icon">
              <el-icon><component :is="item.icon" /></el-icon>
            </span>
            <span class="menu-search__meta">
              <strong>{{ item.title }}</strong>
              <span>{{ item.groupTitle }} · {{ item.path }}</span>
            </span>
            <el-icon class="menu-search__arrow"><ArrowRight /></el-icon>
          </button>
        </li>
      </ul>
      <el-empty v-else description="没有匹配的菜单项" :image-size="72" />
    </div>
  </el-dialog>
</template>

<style scoped>
.menu-search {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.menu-search__list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 360px;
  margin: 0;
  padding: 0;
  list-style: none;
  overflow-y: auto;
}

.menu-search__item {
  width: 100%;
  text-align: left;
  font: inherit;
  background: transparent;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 12px;
  border-radius: 9px;
  border: 1px solid transparent;
  cursor: pointer;
  transition: all 0.14s ease;
}

.menu-search__item.is-selected,
.menu-search__item:hover {
  border-color: var(--el-color-primary-light-7);
  background: var(--admin-brand-surface);
}

.menu-search__icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border-radius: 8px;
  background: #f1f5f9;
  color: #334155;
  font-size: 17px;
  flex-shrink: 0;
}

.menu-search__item.is-selected .menu-search__icon {
  background: var(--el-color-primary);
  color: #fff;
}

.menu-search__meta {
  flex: 1;
  min-width: 0;
}

.menu-search__meta strong {
  display: block;
  font-size: 14px;
  color: #0f172a;
}

.menu-search__meta span {
  display: block;
  margin-top: 2px;
  font-size: 12px;
  color: #64748b;
}

.menu-search__arrow {
  color: #94a3b8;
}
</style>
