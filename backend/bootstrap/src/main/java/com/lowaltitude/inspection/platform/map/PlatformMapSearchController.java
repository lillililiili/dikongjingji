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

/**
 * 公开地图地点检索（contracts/openapi-platform-resources.yaml 1.3.0）：
 * 供客户端收货地址等地图选点按城市检索平台常用地点与高德 POI，并返回 GCJ-02 底图中心坐标与底图可用状态。
 */
@RestController
public final class PlatformMapSearchController {

    private final ActivityMeetingMap map;

    PlatformMapSearchController(ActivityMeetingMap map) {
        this.map = map;
    }

    @GetMapping("/api/v1/platform/map/search")
    ActivityMeetingMap.Results search(
            @RequestParam String cityCode,
            @RequestParam(defaultValue = "") String keyword,
            @RequestParam(required = false) Double longitude,
            @RequestParam(required = false) Double latitude
    ) {
        String trimmedKeyword = keyword == null ? "" : keyword.strip();
        if (cityCode == null || !cityCode.matches("[0-9]{6}") || trimmedKeyword.length() > 80) {
            throw new IllegalArgumentException("invalid map search");
        }
        if ((longitude == null) != (latitude == null)
                || (longitude != null && !ActivityMeetingMap.valid(longitude, latitude))) {
            throw new IllegalArgumentException("invalid saved coordinates");
        }
        ActivityMeetingMap.Results results = map.search(cityCode, trimmedKeyword);
        return longitude == null
                ? results
                : new ActivityMeetingMap.Results(
                        results.places(),
                        Gcj02Transform.fromWgs84(longitude, latitude),
                        results.mapAvailable());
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
}
