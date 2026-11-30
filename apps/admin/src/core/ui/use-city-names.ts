import type { CascaderOption } from 'element-plus'
import { computed, onMounted, ref, shallowRef } from 'vue'

import { http } from '@/core/http'

export interface CityNode {
  code: string
  name: string
  provinceName: string
}

export interface ProvinceNode {
  code: string
  name: string
  cities: Array<{ code: string, name: string }>
}

interface CityDirectoryResponse {
  provinces: ProvinceNode[]
}

const PRESET_PROVINCES: readonly ProvinceNode[] = [
  { code: '370000', name: '山东省', cities: [
    { code: '370100', name: '济南市' },
    { code: '370200', name: '青岛市' },
    { code: '370300', name: '淄博市' },
    { code: '370400', name: '枣庄市' },
    { code: '370500', name: '东营市' },
    { code: '370600', name: '烟台市' },
    { code: '370700', name: '潍坊市' },
    { code: '370800', name: '济宁市' },
    { code: '370900', name: '泰安市' },
    { code: '371000', name: '威海市' },
    { code: '371100', name: '日照市' },
    { code: '371300', name: '临沂市' },
    { code: '371400', name: '德州市' },
    { code: '371500', name: '聊城市' },
    { code: '371600', name: '滨州市' },
    { code: '371700', name: '菏泽市' },
  ] },
  { code: '110000', name: '北京市', cities: [{ code: '110100', name: '北京市' }] },
  { code: '120000', name: '天津市', cities: [{ code: '120100', name: '天津市' }] },
  { code: '310000', name: '上海市', cities: [{ code: '310100', name: '上海市' }] },
  { code: '500000', name: '重庆市', cities: [{ code: '500100', name: '重庆市' }] },
  { code: '320000', name: '江苏省', cities: [{ code: '320100', name: '南京市' }] },
  { code: '330000', name: '浙江省', cities: [{ code: '330100', name: '杭州市' }] },
  { code: '440000', name: '广东省', cities: [
    { code: '440100', name: '广州市' },
    { code: '440300', name: '深圳市' },
  ] },
]

const loadedProvinces = shallowRef<ProvinceNode[]>([])
const loading = ref(false)
let pendingLoad: Promise<void> | null = null

async function ensureCitiesLoaded(): Promise<void> {
  if (loadedProvinces.value.length > 0) return
  if (!pendingLoad) {
    loading.value = true
    pendingLoad = http
      .get<CityDirectoryResponse>('/api/v1/platform/cities')
      .then((directory) => {
        if (Array.isArray(directory?.provinces) && directory.provinces.length > 0) {
          loadedProvinces.value = directory.provinces
        }
      })
      .catch(() => {
        // 单测未桩公开城市目录接口时静默回退预设省市
      })
      .finally(() => {
        loading.value = false
        pendingLoad = null
      })
  }
  await pendingLoad
}

export function useCityNames() {
  onMounted(() => {
    void ensureCitiesLoaded()
  })

  const activeProvinces = computed<readonly ProvinceNode[]>(() =>
    loadedProvinces.value.length > 0 ? loadedProvinces.value : PRESET_PROVINCES,
  )

  const cities = computed<CityNode[]>(() =>
    activeProvinces.value.flatMap((province) =>
      province.cities.map((city) => ({
        code: city.code,
        name: city.name,
        provinceName: province.name,
      })),
    ),
  )

  const nameMap = computed<Record<string, string>>(() => {
    const map: Record<string, string> = {}
    for (const city of cities.value) {
      map[city.code] = city.name
    }
    return map
  })

  const cascaderOptions = computed<CascaderOption[]>(() =>
    activeProvinces.value
      .filter((province) => province.cities.length > 0)
      .map((province) => ({
        value: `province:${province.code}`,
        label: province.name,
        children: province.cities.map((city) => ({
          value: city.code,
          label: city.name,
        })),
      })),
  )

  function buildCascaderOptions(
    selectedCodes: readonly string[],
    knownNames?: Readonly<Record<string, string | null>>,
  ): CascaderOption[] {
    const existingCodes = new Set(cities.value.map((city) => city.code))
    const missing = selectedCodes
      .filter((code) => Boolean(code) && !existingCodes.has(code))
      .map((code) => ({
        value: code,
        label: knownNames?.[code] ?? code,
      }))
    if (missing.length === 0) return cascaderOptions.value
    return [
      {
        value: 'province:_selected',
        label: '已选城市',
        children: missing,
      },
      ...cascaderOptions.value,
    ]
  }

  function cityName(cityCode: string | null | undefined, emptyLabel = '全国'): string {
    if (!cityCode) return emptyLabel
    return nameMap.value[cityCode] ?? cityCode
  }

  return {
    provinces: activeProvinces,
    cities,
    loading,
    cascaderOptions,
    buildCascaderOptions,
    cityName,
    ensureCitiesLoaded,
  }
}
