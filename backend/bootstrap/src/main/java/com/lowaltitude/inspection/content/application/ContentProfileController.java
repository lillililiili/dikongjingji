package com.lowaltitude.inspection.content.application;

import com.lowaltitude.inspection.ops.OpsActor;
import com.lowaltitude.inspection.ops.media.OpsMediaService;
import org.springframework.http.MediaType;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.ModelAttribute;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

/** 当前用户的资料。账号只从受信身份取得。 */
@RestController
public final class ContentProfileController {
    private static final String PATH = "/api/v1/content/profile";
    private final ContentProfileService profiles;
    private final OpsMediaService media;

    public ContentProfileController(ContentProfileService profiles, OpsMediaService media) {
        this.profiles = profiles;
        this.media = media;
    }

    record Edit(String nickname, String bio, Boolean removeAvatar) {}
    record WithAvatar(String nickname, String bio, MultipartFile file) {}

    @GetMapping(PATH)
    public ContentProfileService.Profile profile(Authentication authentication) {
        return profiles.read(ContentSubjects.actor(authentication).accountId());
    }

    @PutMapping(path = PATH, consumes = MediaType.APPLICATION_JSON_VALUE)
    public ContentProfileService.Profile edit(Authentication authentication, @RequestBody Edit edit) {
        var id = ContentSubjects.actor(authentication).accountId();
        if (edit.removeAvatar() == null) throw new IllegalArgumentException("missing avatar selection");
        return profiles.save(id, profiles.validate(edit.nickname(), edit.bio()), null, edit.removeAvatar());
    }

    @PostMapping(path = PATH, consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ContentProfileService.Profile replace(Authentication authentication, @ModelAttribute WithAvatar form) {
        var id = ContentSubjects.actor(authentication).accountId();
        var text = profiles.validate(form.nickname(), form.bio());
        var uploaded = media.upload(ProfileAvatar.encode(form.file()), new OpsActor(id, null));
        return profiles.save(id, text, uploaded.url(), false);
    }
}
