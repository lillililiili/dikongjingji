package com.lowaltitude.inspection.content.application;

import static com.lowaltitude.inspection.content.application.CircleLinkController.Error.GRANT_INVALID;

import java.util.UUID;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Service;

/** 仅圈内业务显式切换身份。申请、确认、解除和圈外权限始终以原登录身份为准。 */
@Service
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
final class CircleSession {
    private final CircleIdentity identities;
    private final CircleLinkService links;
    private final HttpServletRequest request;

    CircleSession(CircleIdentity identities, CircleLinkService links, HttpServletRequest request) {
        this.identities = identities;
        this.links = links;
        this.request = request;
    }

    CircleIdentity.Actor require(Authentication auth, String kind) {
        var actor = viewer(auth, kind);
        if (actor == null) throw new ContentException(ContentException.Error.UNAUTHORIZED);
        return actor;
    }

    CircleIdentity.Actor viewer(Authentication auth, String kind) {
        var actor = identities.viewer(auth, kind);
        var grants = request.getHeaders("X-Circle-Grant");
        if (!grants.hasMoreElements()) return actor;
        String value = grants.nextElement();
        if (actor == null || !actor.pilot() || grants.hasMoreElements()) throw GRANT_INVALID.failure();
        UUID grant;
        try {
            grant = UUID.fromString(value);
        } catch (IllegalArgumentException malformed) {
            throw GRANT_INVALID.failure();
        }
        if (!grant.toString().equals(value)) throw GRANT_INVALID.failure();
        return links.resolve(auth, actor, grant);
    }
}
