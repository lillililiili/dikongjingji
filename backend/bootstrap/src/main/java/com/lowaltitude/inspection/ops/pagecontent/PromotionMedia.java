package com.lowaltitude.inspection.ops.pagecontent;

import java.util.Objects;
import java.util.regex.Pattern;

import com.lowaltitude.inspection.media.DevelopmentMediaPath;
import com.lowaltitude.inspection.ops.common.OpsException;
import com.lowaltitude.inspection.ops.media.OpsMediaService;
import com.lowaltitude.inspection.ops.media.OpsMediaStore;
import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;
import org.springframework.stereotype.Component;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;

@Component
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
class PromotionMedia {
    private static final Pattern KEY = Pattern.compile("ops-media/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}[.](?:jpg|png|webp)");
    private final OpsMediaStore store;
    private final boolean development;

    PromotionMedia(OpsMediaStore store, Environment environment) {
        this.store = store;
        this.development = environment.acceptsProfiles(Profiles.of("dev"));
    }

    boolean visible(String ref) {
        return ref != null && !ref.isBlank() && (development || !DevelopmentMediaPath.matches(ref));
    }

    String url(String ref) {
        if (ref == null || !KEY.matcher(ref).matches()) return Objects.toString(ref,"");
        try {
            return store.publicUrl(ref);
        } catch (OpsMediaStore.UnavailableException unavailable) {
            throw new OpsException(OpsMediaService.Error.STORE_UNAVAILABLE);
        }
    }

    String storeRef(String input, PromotionTargets.Option target, String... retained) {
        if (input.isEmpty()) return "";
        for (String ref : retained) {
            if (ref != null && (input.equals(ref) || input.equals(url(ref)))) return ref;
        }
        var upload = KEY.matcher(input);
        if (upload.find() && input.equals(url(upload.group()))) return upload.group();
        if (target != null && input.equals(target.imageUrl()) && visible(input)) return input;
        throw new OpsException(PromotionError.PICTURE);
    }

    void verifyUpload(String ref) {
        if (!KEY.matcher(ref).matches()) return;
        try {
            if (store.read(ref) == null) throw new OpsException(PromotionError.PICTURE);
        } catch (OpsMediaStore.UnavailableException unavailable) {
            throw new OpsException(OpsMediaService.Error.STORE_UNAVAILABLE);
        }
    }
}
