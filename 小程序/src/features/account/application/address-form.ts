import type { PlatformProvince } from '../../../shared/city/domain/city-directory'

import {
  ADDRESS_DETAIL_MAX_LENGTH,
  ADDRESS_LOCATION_NAME_MAX_LENGTH,
  ADDRESS_NAME_MAX_LENGTH,
  ADDRESS_TAG_MAX_LENGTH,
  type Address,
  type AddressForm,
} from '../domain/address'

// The same rules as the server, so the save button only lights up for a form it will accept.
const PHONE = /^1[3-9]\d{9}$/

export const EMPTY_ADDRESS_FORM: AddressForm = {
  recipientName: '',
  phone: '',
  cityCode: '',
  detail: '',
  isDefault: false,
}

export function formFromAddress(address: Address): AddressForm {
  const base: AddressForm = {
    recipientName: address.recipientName,
    phone: address.phone,
    cityCode: address.region.cityCode,
    detail: address.detail,
    isDefault: address.isDefault,
  }
  if (address.locationName !== undefined) base.locationName = address.locationName
  if (address.latitude !== undefined) base.latitude = address.latitude
  if (address.longitude !== undefined) base.longitude = address.longitude
  if (address.tag !== undefined) base.tag = address.tag
  return base
}

export type AddressFormProblem = 'NAME' | 'PHONE' | 'CITY' | 'DETAIL' | 'LOCATION' | 'TAG'

export function findAddressFormProblems(form: AddressForm): AddressFormProblem[] {
  const problems: AddressFormProblem[] = []
  const name = form.recipientName.trim()
  if (!name || name.length > ADDRESS_NAME_MAX_LENGTH) problems.push('NAME')
  if (!PHONE.test(form.phone.trim())) problems.push('PHONE')
  if (!form.cityCode) problems.push('CITY')
  const detail = form.detail.trim()
  if (!detail || detail.length > ADDRESS_DETAIL_MAX_LENGTH) problems.push('DETAIL')
  const locationName = form.locationName?.trim() ?? ''
  const hasLat = form.latitude !== null && form.latitude !== undefined
  const hasLng = form.longitude !== null && form.longitude !== undefined
  if (locationName.length > ADDRESS_LOCATION_NAME_MAX_LENGTH || hasLat !== hasLng) {
    problems.push('LOCATION')
  } else if (hasLat && hasLng && (
    !Number.isFinite(form.latitude) || Math.abs(form.latitude!) > 90
    || !Number.isFinite(form.longitude) || Math.abs(form.longitude!) > 180
  )) {
    problems.push('LOCATION')
  }
  const tag = form.tag?.trim() ?? ''
  if (tag.length > ADDRESS_TAG_MAX_LENGTH) problems.push('TAG')
  return problems
}

export function trimAddressForm(form: AddressForm): AddressForm {
  const trimmed: AddressForm = {
    recipientName: form.recipientName.trim(),
    phone: form.phone.trim(),
    cityCode: form.cityCode,
    detail: form.detail.trim(),
    isDefault: form.isDefault,
  }
  if ('locationName' in form) {
    trimmed.locationName = form.locationName?.trim() ? form.locationName.trim() : null
  }
  if ('latitude' in form || 'longitude' in form) {
    const hasCoords = typeof form.latitude === 'number' && typeof form.longitude === 'number'
      && Number.isFinite(form.latitude) && Number.isFinite(form.longitude)
    trimmed.latitude = hasCoords ? Number(form.latitude!.toFixed(6)) : null
    trimmed.longitude = hasCoords ? Number(form.longitude!.toFixed(6)) : null
  }
  if ('tag' in form) {
    trimmed.tag = form.tag?.trim() ? form.tag.trim() : null
  }
  return trimmed
}

// "138****2026": shown everywhere except the edit form.
export function maskPhone(phone: string): string {
  return /^\d{11}$/.test(phone) ? `${phone.slice(0, 3)}****${phone.slice(7)}` : phone
}

// "山东省东营市东营区 示例路 88 号" (board AddressList): the region runs straight into the detail,
// which starts with the district; a municipality's province and city share one name.
export function formatAddressLine(address: Address): string {
  const { provinceName, cityName } = address.region
  const region = provinceName === cityName ? cityName : `${provinceName}${cityName}`
  return `${region}${address.detail}`
}

/** 去掉逆地理完整地址前重复的省、市名称，保留区县及街道小区。 */
export function stripRegionPrefix(
  rawAddress: string,
  provinceName?: string | null,
  cityName?: string | null,
): string {
  let result = rawAddress.trim()
  const candidates = [provinceName, cityName]
    .filter((item): item is string => Boolean(item && item.trim()))
    .map((item) => item.trim())
  for (const name of candidates) {
    if (result.startsWith(name)) {
      result = result.slice(name.length).trim()
    } else {
      const short = name.replace(/(省|市|自治区|特别行政区)$/, '')
      if (short.length >= 2 && result.startsWith(short)) {
        result = result.slice(short.length).trim()
      }
    }
  }
  return result || rawAddress.trim()
}

/** 将“收货地址（街道/小区/大厦）”与“门牌号（楼栋/单元/室）”合并成后端保存的 detail。 */
export function composeAddressDetail(streetAddress: string, houseNo: string): string {
  const street = streetAddress.trim()
  const house = houseNo.trim()
  if (!street) return house
  if (!house) return street
  if (street.endsWith(house)) return street
  return `${street} ${house}`
}

const HOUSE_TAIL_PATTERN = /^(.*\S)\s+([A-Za-z0-9一二三四五六七八九十甲乙丙丁]+(?:号楼|栋|幢|座|单元|层|楼|室|号|弄|排)[\S]*)$/

/** 编辑已有地址时，将末尾独立的楼栋门牌拆回“门牌号”输入框，方便单独修改。 */
export function splitAddressDetail(
  detail: string,
  locationName?: string | null,
): { streetAddress: string; houseNo: string } {
  const clean = detail.trim()
  const loc = locationName?.trim()
  if (loc) {
    const idx = clean.indexOf(loc)
    if (idx >= 0) {
      const after = clean.slice(idx + loc.length).trim()
      if (after) {
        return { streetAddress: clean.slice(0, idx + loc.length).trim(), houseNo: after }
      }
    }
  }
  const matched = HOUSE_TAIL_PATTERN.exec(clean)
  if (matched) {
    return { streetAddress: matched[1].trim(), houseNo: matched[2].trim() }
  }
  return { streetAddress: clean, houseNo: '' }
}

export interface ParsedSmartAddress {
  recipientName?: string
  phone?: string
  cityCode?: string
  streetAddress?: string
  houseNo?: string
}

/**
 * 京东 / 淘宝式粘贴地址智能识别：
 * 从一整段文本中自动识别 11 位手机号、省市编码、收货人姓名、街道小区与门牌号。
 */
export function parseSmartAddressText(
  rawText: string,
  provinces: readonly PlatformProvince[],
): ParsedSmartAddress {
  let working = rawText
    .replace(/[\r\n]+/g, ' ')
    .replace(/(收货人|收件人|联系人|姓名|手机号码|手机号|电话|联系电话|所在地区|收货地址|详细地址|地址)\s*[：:]/g, ' ')
    .trim()
  if (!working) return {}

  const parsed: ParsedSmartAddress = {}

  // 1. 提取手机号（兼容 138-0013-8000 或 138 0013 8000）
  const phoneMatch = /(?:^|[^\d])(1[3-9]\d[\s-]?\d{4}[\s-]?\d{4})(?!\d)/.exec(working)
  if (phoneMatch) {
    parsed.phone = phoneMatch[1].replace(/[\s-]/g, '')
    working = (working.slice(0, phoneMatch.index) + ' ' + working.slice(phoneMatch.index + phoneMatch[0].length)).trim()
  }

  // 2. 匹配省与地级市
  let matchedProvinceName: string | null = null
  let matchedCityName: string | null = null
  for (const province of provinces) {
    const shortProvince = province.name.replace(/(省|市|自治区|壮族自治区|回族自治区|维吾尔自治区|特别行政区)$/, '')
    for (const city of province.cities) {
      const shortCity = city.name.replace(/(市|地区|自治州|盟)$/, '')
      if (working.includes(city.name) || (shortCity.length >= 2 && working.includes(shortCity))) {
        parsed.cityCode = city.code
        matchedProvinceName = province.name
        matchedCityName = city.name
        break
      }
    }
    if (parsed.cityCode) break
    if (shortProvince.length >= 2 && working.includes(province.name) && province.cities.length === 1) {
      parsed.cityCode = province.cities[0].code
      matchedProvinceName = province.name
      matchedCityName = province.cities[0].name
      break
    }
  }

  // 3. 拆分姓名与地址片段
  const tokens = working
    .split(/[,，;；|\s]+/)
    .map((item) => item.trim())
    .filter(Boolean)

  const addressParts: string[] = []
  const ADDRESS_KEYWORDS = /(省|市|区|县|镇|乡|街道|路|街|道|巷|弄|号|栋|幢|单元|室|楼|大厦|广场|小区|花园|苑|园|城|村|中心|校区)/

  for (const token of tokens) {
    if (!parsed.recipientName && token.length >= 2 && token.length <= 10 && !/\d/.test(token) && !ADDRESS_KEYWORDS.test(token)) {
      parsed.recipientName = token
    } else {
      addressParts.push(token)
    }
  }

  // 如果只有连在一起的一串（如“山东省济南市历下区工业北路71号张三”或“张三山东省济南市…”）
  let combinedAddress = addressParts.join(' ')
  if (!parsed.recipientName && tokens.length === 1 && matchedProvinceName) {
    const provShort = matchedProvinceName.replace(/(省|市|自治区.*)$/, '')
    const idx = working.indexOf(provShort)
    if (idx >= 2 && idx <= 8) {
      parsed.recipientName = working.slice(0, idx).trim()
      combinedAddress = working.slice(idx).trim()
    }
  }

  if (combinedAddress) {
    const stripped = stripRegionPrefix(combinedAddress, matchedProvinceName, matchedCityName)
    const { streetAddress, houseNo } = splitAddressDetail(stripped)
    if (streetAddress) parsed.streetAddress = streetAddress.slice(0, ADDRESS_DETAIL_MAX_LENGTH)
    if (houseNo) parsed.houseNo = houseNo
  }

  return parsed
}
