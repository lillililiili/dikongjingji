package com.lowaltitude.inspection.platform.map;

import com.lowaltitude.inspection.ops.OpsActors;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/{scope:ops|provider}/activity-map")
public class ActivityMeetingMapController {
    private final ActivityMeetingMap map;
    private final MapGeocoder geocoder;
    private final OpsActors actors;

    public ActivityMeetingMapController(ActivityMeetingMap map, MapGeocoder geocoder, OpsActors actors) {
        this.map = map;
        this.geocoder = geocoder;
        this.actors = actors;
    }

    private void authorize(String scope, Authentication auth) {
        if ("ops".equals(scope)) actors.operator(auth);
        else actors.provider(auth);
    }

    @GetMapping("/search")
    ActivityMeetingMap.Results search(@PathVariable String scope, Authentication auth, @RequestParam String cityCode,
                                      @RequestParam(defaultValue = "") String keyword,
                                      @RequestParam(required = false) Double longitude,
                                      @RequestParam(required = false) Double latitude) {
        authorize(scope, auth);
        if (!cityCode.matches("[0-9]{6}") || keyword.length() > 120) throw new IllegalArgumentException("invalid search");
        if ((longitude == null) != (latitude == null)
                || (longitude != null && !ActivityMeetingMap.valid(longitude, latitude))) {
            throw new IllegalArgumentException("invalid saved meeting point");
        }
        var results = map.search(cityCode, keyword.strip());
        return longitude == null ? results : new ActivityMeetingMap.Results(results.places(),
                Gcj02Transform.fromWgs84(longitude, latitude), results.mapAvailable());
    }

    @GetMapping("/image")
    ResponseEntity<byte[]> image(@PathVariable String scope, Authentication auth, @RequestParam double longitude,
                                 @RequestParam double latitude, @RequestParam int zoom) {
        authorize(scope, auth);
        if (!ActivityMeetingMap.valid(longitude, latitude) || zoom < 3 || zoom > 17) throw new IllegalArgumentException("invalid map");
        return map.image(longitude, latitude, zoom, 600, 300)
                .map(bytes -> ResponseEntity.ok().cacheControl(CacheControl.noStore()).contentType(MediaType.IMAGE_PNG).body(bytes))
                .orElseGet(() -> ResponseEntity.status(503).build());
    }

    record Resolved(String cityCode, String address, Gcj02Transform.LngLat point) {}

    @GetMapping("/resolve")
    ResponseEntity<Resolved> resolve(@PathVariable String scope, Authentication auth, @RequestParam String cityCode,
                                     @RequestParam double longitude, @RequestParam double latitude) {
        authorize(scope, auth);
        if (!cityCode.matches("[0-9]{6}") || !ActivityMeetingMap.valid(longitude, latitude)) {
            throw new IllegalArgumentException("invalid map point");
        }
        var point = Gcj02Transform.toWgs84(longitude, latitude);
        var address = geocoder.reverse(point.longitude(), point.latitude());
        if (address.isEmpty()) return ResponseEntity.status(503).build();
        if (!cityCode.equals(address.get().cityCode())) return ResponseEntity.unprocessableEntity().build();
        return ResponseEntity.ok(new Resolved(cityCode, address.get().formattedAddress(), point));
    }
}
