// Mirrors contracts/openapi-account.yaml. The phone number comes back whole to its owner;
// pages show it masked.

export interface AddressRegion {
  provinceCode: string
  provinceName: string
  cityCode: string
  cityName: string
}

export interface Address {
  addressId: string
  recipientName: string
  phone: string
  region: AddressRegion
  detail: string
  isDefault: boolean
  locationName?: string | null
  latitude?: number | null
  longitude?: number | null
  tag?: string | null
}

export interface AddressForm {
  recipientName: string
  phone: string
  cityCode: string
  detail: string
  isDefault: boolean
  locationName?: string | null
  latitude?: number | null
  longitude?: number | null
  tag?: string | null
}

export const ADDRESS_NAME_MAX_LENGTH = 20
export const ADDRESS_DETAIL_MAX_LENGTH = 80
export const ADDRESS_LOCATION_NAME_MAX_LENGTH = 60
export const ADDRESS_TAG_MAX_LENGTH = 12
export const ADDRESS_LIMIT = 20
export const ADDRESS_PRESET_TAGS = ['家', '公司', '学校'] as const
