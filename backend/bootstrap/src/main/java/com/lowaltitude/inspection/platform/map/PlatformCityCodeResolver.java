package com.lowaltitude.inspection.platform.map;

import java.util.Optional;

/** 把服务商返回的区县级 adcode 对到平台城市目录里的地级市 cityCode；对不上返回空。 */
@FunctionalInterface
public interface PlatformCityCodeResolver {

    Optional<String> resolve(String adcode);

    static PlatformCityCodeResolver none() {
        return adcode -> Optional.empty();
    }
}
