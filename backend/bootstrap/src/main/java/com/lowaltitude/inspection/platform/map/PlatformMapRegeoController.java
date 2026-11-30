package com.lowaltitude.inspection.platform.map;

import java.util.UUID;

import com.lowaltitude.inspection.bootstrap.api.ApiError;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;

/** 公开读取：WGS84 坐标 → 地址（contracts/openapi-platform-resources.yaml 1.1.0），给地图选点拖动图钉后预填地址。 */
@RestController
public final class PlatformMapRegeoController {

    private final MapGeocoder geocoder;

    PlatformMapRegeoController(MapGeocoder geocoder) {
        this.geocoder = geocoder;
    }

    @GetMapping("/api/v1/platform/map/regeo")
    ResponseEntity<MapAddressView> regeo(
            @RequestParam double longitude,
            @RequestParam double latitude
    ) {
        if (!Double.isFinite(longitude) || Math.abs(longitude) > 180
                || !Double.isFinite(latitude) || Math.abs(latitude) > 90) {
            throw new IllegalArgumentException("coordinates are out of range");
        }
        return geocoder.reverse(longitude, latitude)
                .map(address -> ResponseEntity.ok(MapAddressView.from(address)))
                .orElseGet(() -> ResponseEntity.noContent().build());
    }

    @ExceptionHandler({IllegalArgumentException.class, MethodArgumentTypeMismatchException.class,
            MissingServletRequestParameterException.class})
    ResponseEntity<ApiError> handleInvalidArgument(HttpServletRequest request) {
        String requestId = request.getHeader("X-Request-Id");
        return ResponseEntity.badRequest()
                .body(new ApiError(
                        "COMMON_INVALID_ARGUMENT",
                        "请求参数无效",
                        requestId == null || requestId.isBlank() ? UUID.randomUUID().toString() : requestId));
    }

    record MapAddressView(
            String formattedAddress,
            String cityCode,
            String province,
            String city,
            String district,
            String street
    ) {
        static MapAddressView from(MapGeocoder.Address address) {
            return new MapAddressView(
                    address.formattedAddress(),
                    address.cityCode(),
                    address.province(),
                    address.city(),
                    address.district(),
                    address.street());
        }
    }
}
