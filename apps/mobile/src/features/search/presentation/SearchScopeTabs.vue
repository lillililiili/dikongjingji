<script setup lang="ts">
import { computed } from 'vue'

import { DISCOVER_CHANNEL_LABELS } from '@/features/content/application/content-view'
import { DISCOVER_CHANNELS, type DiscoverChannel } from '@/features/content/domain/content'
import { SEARCH_SCOPES, SEARCH_SCOPE_LABELS, isSearchScope, type SearchScope } from '../domain/search'

const props = defineProps<{ scope: SearchScope | DiscoverChannel }>()
const emit = defineEmits<{ select: [scope: SearchScope]; selectChannel: [channel: DiscoverChannel] }>()
const tabs = computed(() => isSearchScope(props.scope) ? SEARCH_SCOPES : DISCOVER_CHANNELS)
const labels = { ...SEARCH_SCOPE_LABELS, ...DISCOVER_CHANNEL_LABELS, RECOMMEND: '全部' }

function select(item: SearchScope | DiscoverChannel): void {
  if (isSearchScope(item)) emit('select', item)
  else emit('selectChannel', item)
}
</script>

<template>
  <view class="search-scopes" role="tablist" aria-label="搜索范围">
    <button
      v-for="item in tabs"
      :key="item"
      :class="['search-scopes__tab', { 'search-scopes__tab--on': item === scope }]"
      :data-testid="`search-scope-${item.toLowerCase()}`"
      role="tab"
      :aria-selected="item === scope"
      @click="select(item)"
    >
      {{ labels[item] }}
      <view v-if="item === scope" class="search-scopes__bar" />
    </button>
  </view>
</template>

<style scoped>
.search-scopes {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(0, 1fr);
  padding: 0 8px;
}

.search-scopes__tab {
  position: relative;
  display: flex;
  width: 100%;
  height: 42px;
  margin: 0;
  padding: 0;
  align-items: center;
  justify-content: center;
  border: 0;
  color: #627187;
  background: transparent;
  font-family: inherit;
  font-size: 15px;
  font-weight: 400;
  line-height: 1.2;
  white-space: nowrap;
}

.search-scopes__tab::after {
  border: 0;
}

.search-scopes__tab--on {
  color: #202c42;
  font-size: 16px;
  font-weight: 700;
}

.search-scopes__bar {
  position: absolute;
  bottom: 4px;
  left: 50%;
  width: 16px;
  height: 3px;
  margin-left: -8px;
  border-radius: 3px;
  background: #ff6a00;
}
</style>
