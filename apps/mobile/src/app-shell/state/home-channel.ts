import { defineStore } from 'pinia'

import { DEFAULT_PLATFORM_CHANNEL, type PlatformChannelCode } from '../../features/platform/domain/platform-channel'
import {
  DEFAULT_HOME_CHANNEL,
  type HomeChannelCode,
} from '../navigation/home-channels'

interface HomeChannelState {
  activeChannel: Exclude<HomeChannelCode, 'MALL'>
  activeServiceType: PlatformChannelCode
}

export const useHomeChannelStore = defineStore('home-channel', {
  state: (): HomeChannelState => ({
    activeChannel: DEFAULT_HOME_CHANNEL,
    activeServiceType: DEFAULT_PLATFORM_CHANNEL,
  }),
  actions: {
    selectChannel(channel: Exclude<HomeChannelCode, 'MALL'>): void {
      if (channel !== 'SERVICE') this.activeServiceType = DEFAULT_PLATFORM_CHANNEL
      this.activeChannel = channel
    },
  },
})
