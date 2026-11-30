package com.lowaltitude.inspection.platform.map;

import java.util.Optional;

/**
 * 逆地理编码端口（S5-10 地图经端口）：WGS84 经纬度 → 文字地址。拿不到地址（服务商没配、出错、超时、无结果）
 * 一律返回空，由调用方保持“手填地址”。
 */
public interface MapGeocoder {

    Optional<Address> reverse(double longitude, double latitude);

    /**
     * @param formattedAddress 服务商给出的完整地址，一定有
     * @param cityCode         能对上平台城市目录（地级市 adcode）时给，否则 null
     * @param province         省，没有则 null
     * @param city             市（直辖市用省名），没有则 null
     * @param district         区县，没有则 null
     * @param street           街道（含门牌号），没有则 null
     */
    record Address(
            String formattedAddress,
            String cityCode,
            String province,
            String city,
            String district,
            String street
    ) {
        public Address {
            if (formattedAddress == null || formattedAddress.isBlank()) {
                throw new IllegalArgumentException("formattedAddress must not be blank");
            }
        }
    }

    /** provider=none：没有服务商，永远没有地址。 */
    static MapGeocoder unavailable() {
        return (longitude, latitude) -> Optional.empty();
    }
}
