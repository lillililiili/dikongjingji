package com.lowaltitude.inspection.platform.map;

import java.time.Duration;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class PlatformMapPreviewController {
    private final ActivityMeetingMap map;

    PlatformMapPreviewController(ActivityMeetingMap map) {
        this.map = map;
    }

    @GetMapping("/api/v1/platform/map/preview")
    ResponseEntity<byte[]> preview(@RequestParam double longitude, @RequestParam double latitude,
                                   @RequestParam int zoom, @RequestParam int width, @RequestParam int height) {
        if (!ActivityMeetingMap.valid(longitude, latitude) || zoom < 3 || zoom > 17
                || width < 64 || width > 1024 || height < 64 || height > 1024) {
            return ResponseEntity.badRequest().build();
        }
        return map.image(longitude, latitude, zoom, width, height)
                .map(bytes -> ResponseEntity.ok().contentType(MediaType.IMAGE_PNG)
                        .cacheControl(CacheControl.maxAge(Duration.ofMinutes(2)).cachePrivate()).body(bytes))
                .orElseGet(() -> ResponseEntity.status(503).cacheControl(CacheControl.noStore()).build());
    }
}
