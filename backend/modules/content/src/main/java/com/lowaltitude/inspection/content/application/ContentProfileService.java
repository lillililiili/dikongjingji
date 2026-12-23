package com.lowaltitude.inspection.content.application;

import java.util.UUID;

import com.lowaltitude.inspection.content.infrastructure.persistence.ContentProfileMapper;
import org.springframework.transaction.annotation.Transactional;

/** 仅用户主动设置的昵称和简介公开。原有账号显示名和联系方式不复制到公开资料。 */
public class ContentProfileService {
    private final ContentProfileMapper mapper;
    private final ContentPorts.ProfileWriter accounts;
    private final ContentTextFilter filter;

    ContentProfileService(ContentProfileMapper mapper, ContentPorts.ProfileWriter accounts, ContentTextFilter filter) {
        this.mapper = mapper;
        this.accounts = accounts;
        this.filter = filter;
    }

    record Profile(String nickname, String bio, String avatarUrl) {}
    record Text(String nickname, String bio) {}

    @Transactional(readOnly = true)
    public Profile read(UUID id) {
        var row = mapper.find(id);
        return row == null ? new Profile(null, null, null) : new Profile(row.nickname(), row.bio(), row.avatarUrl());
    }

    Text validate(String nickname, String bio) {
        String name = clean(nickname, 20, false);
        String intro = clean(bio, 100, true);
        if (filter.blocks((name == null ? "" : name) + "\n" + (intro == null ? "" : intro))) {
            throw new ContentException(ContentException.Error.PROFILE_BLOCKED);
        }
        return new Text(name, intro);
    }

    private static String clean(String raw, int limit, boolean multiline) {
        if (raw == null) throw new IllegalArgumentException("missing profile field");
        String text = raw.replace("\r\n", "\n").strip();
        if (text.isEmpty()) return null;
        if (text.codePointCount(0, text.length()) > limit
                || text.codePoints().anyMatch(c -> (Character.isISOControl(c) && !(multiline && c == '\n'))
                    || c == 0x2028 || c == 0x2029 || (c >= 0x202a && c <= 0x202e))) {
            throw new IllegalArgumentException("invalid profile field");
        }
        return text;
    }

    /** uploadedUrl 只能来自本次服务器图片处理，客户端不传 URL。 */
    @Transactional
    public Profile save(UUID id, Text text, String uploadedUrl, boolean removeAvatar) {
        if (!accounts.lockActive(id)) throw new ContentException(ContentException.Error.UNAUTHORIZED);
        mapper.save(id, text.nickname(), text.bio(), uploadedUrl, removeAvatar);
        return read(id);
    }

    @Transactional
    public void eraseForClosure(UUID id) {
        mapper.erase(id);
    }
}
