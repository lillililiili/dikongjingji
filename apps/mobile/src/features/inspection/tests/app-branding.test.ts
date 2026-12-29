import { describe, expect, it } from 'vitest'

import { APP_ICON, APP_NAME } from '../../../shared/app-brand'
import manifestSource from '../../../manifest.json?raw'
import pilotManifestSource from '../../../../pilot/manifest.json?raw'

interface AppManifest {
  name: string
  h5?: {
    title?: string
  }
  'app-plus': {
    modules?: Record<string, unknown>
    distribute?: {
      icons?: {
        android?: Record<string, string>
        ios?: { appstore: string; iphone: Record<string, string>; ipad: Record<string, string> }
      }
    }
  }
}

const manifest = JSON.parse(manifestSource) as AppManifest

describe('app branding', () => {
  it('uses 人人低空 as the installed app name and H5 title', () => {
    expect(manifest.name).toBe('人人低空')
    expect(manifest.h5?.title).toBe(manifest.name)
    expect(APP_NAME).toBe(manifest.name)
  })

  it('uses 人人低空飞手版 as the installed pilot app name and H5 title', () => {
    const pilot = JSON.parse(pilotManifestSource) as AppManifest
    expect(pilot.name).toBe('人人低空飞手版')
    expect(pilot.h5?.title).toBe(pilot.name)
  })

  it('uses the supplied artwork for Android, iPhone, iPad and the App Store', () => {
    const icons = manifest['app-plus'].distribute?.icons
    const files = import.meta.glob('../../../static/app-icons/*.png')
    function icon(size: number) {
      const file = 'static/app-icons/baigongzhihui-' + size + '.png'
      expect(Object.keys(files)).toContain('../../../' + file)
      return 'src/' + file
    }
    expect(icons?.android).toMatchObject({
      hdpi: icon(72), xhdpi: icon(96), xxhdpi: icon(144), xxxhdpi: icon(192),
    })
    expect('src' + APP_ICON).toBe(icons?.android?.xxxhdpi)
    expect(icons?.ios?.appstore).toBe(icon(1024))
    expect(icons?.ios?.iphone).toMatchObject({ 'app@2x': icon(120), 'app@3x': icon(180) })
    expect(icons?.ios?.ipad).toMatchObject({ app: icon(76), 'app@2x': icon(152), 'proapp@2x': icon(167) })
  })

  it('packs the barcode module that uni.scanCode needs (扫一扫 and 工作模式核销)', () => {
    expect(manifest['app-plus'].modules).toHaveProperty('Barcode')
    expect(manifest['app-plus'].modules).toHaveProperty('Camera')
  })
})
