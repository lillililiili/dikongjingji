import { defineStore } from 'pinia'

import { DEFAULT_PLATFORM_CHANNEL, type PlatformChannelCode } from '../../features/platform/domain/platform-channel'
import { ACTIVITY_PREVIEW_ENABLED } from '../../features/activity/application/activity-preview'
import { EXPERIENCE_PREVIEW_ENABLED } from '../../features/experience/application/experience-preview'
import {
  DEFAULT_HOME_CHANNEL,
  type HomeBrowseView,
  type HomeChannelCode,
  type HomeTabCode,
} from '../navigation/home-channels'

interface HomeChannelState {
  activeView: HomeBrowseView
  lastActivityView: 'ACTIVITY' | 'VENUE'
  activeServiceType: PlatformChannelCode
}

export const useHomeChannelStore = defineStore('home-channel', {
  state: (): HomeChannelState => ({
    activeView: DEFAULT_HOME_CHANNEL,
    lastActivityView: 'ACTIVITY',
    activeServiceType: DEFAULT_PLATFORM_CHANNEL,
  }),
  getters: {
    activeChannel(state): HomeTabCode { return state.activeView === 'VENUE' ? 'ACTIVITY' : state.activeView },
  },
  actions: {
    selectTab(tab: HomeTabCode): void {
      this.selectChannel(tab === 'ACTIVITY' ? this.lastActivityView : tab)
    },
    selectChannel(channel: Exclude<HomeChannelCode, 'MALL'> | 'VENUE'): void {
      if (channel !== 'SERVICE') this.activeServiceType = DEFAULT_PLATFORM_CHANNEL
      if (channel === 'EXPERIENCE' || channel === 'VENUE') {
        if (EXPERIENCE_PREVIEW_ENABLED) this.activeView = 'VENUE'
      } else if (channel === 'ACTIVITY' && !ACTIVITY_PREVIEW_ENABLED) {
        if (EXPERIENCE_PREVIEW_ENABLED) this.activeView = 'VENUE'
      } else {
        this.activeView = channel
      }
      if (this.activeView === 'ACTIVITY' || this.activeView === 'VENUE') this.lastActivityView = this.activeView
    },
  },
})
