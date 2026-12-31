package com.lowaltitude.inspection.content.application;

import java.time.Instant;
import java.util.UUID;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.lowaltitude.inspection.ops.common.OpsError;
import com.lowaltitude.inspection.ops.common.OpsException;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** 关联和解除始终使用登录时的身份，不接受切换后的代办身份。 */
@RestController
@RequestMapping("/api/v1/circle")
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
class CircleLinkController {
    enum Action { CODE, ACCEPT, CONFIRM, REJECT, UNLINK }

    record Request(Action action, String code, UUID id) {
        @Override public String toString() { return "CircleLinkRequest[" + action + "]"; }
    }

    @JsonInclude(JsonInclude.Include.NON_NULL)
    record Pending(UUID id, Instant expiresAt, String customerName) {}

    @JsonInclude(JsonInclude.Include.NON_NULL)
    record State(boolean isPilot, boolean linked, boolean authorized, String name, String customerName,
                 UUID linkId, UUID grantId, Pending link) {
        @Override public String toString() { return "CircleLinkState[linked=" + linked + "]"; }
    }

    @JsonInclude(JsonInclude.Include.NON_NULL)
    record Result(boolean ok, UUID id, String code, Instant expiresAt) {
        @Override public String toString() { return "CircleLinkResult[ok=" + ok + "]"; }
    }

    enum Error implements OpsError {
        GRANT_INVALID(403, "个人身份授权已失效，请重新关联"),
        CODE_INVALID(400, "关联码无效、已使用或已过期");

        private final int status;
        private final String message;
        Error(int status, String message) { this.status = status; this.message = message; }
        public int httpStatus() { return status; }
        public String code() { return "CIRCLE_" + name(); }
        public String message() { return message; }
        OpsException failure() { return new OpsException(this); }
    }

    private final CircleIdentity identities;
    private final CircleLinkService links;

    CircleLinkController(CircleIdentity identities, CircleLinkService links) {
        this.identities = identities;
        this.links = links;
    }

    @GetMapping("/me")
    State me(Authentication auth,
             @RequestHeader(value = "X-Circle-Identity", required = false) String kind,
             @RequestHeader(value = "X-Circle-Grant", required = false) String grant) {
        return links.state(auth, original(auth, kind, grant));
    }

    @PostMapping("/link")
    Result link(Authentication auth,
                @RequestHeader(value = "X-Circle-Identity", required = false) String kind,
                @RequestHeader(value = "X-Circle-Grant", required = false) String grant,
                @RequestBody Request request) {
        // 先结束服务事务，再转换无效码错误，确保失败尝试也计入限流窗口。
        return links.execute(auth, original(auth, kind, grant), request).orElseThrow(Error.CODE_INVALID::failure);
    }

    private CircleIdentity.Actor original(Authentication auth, String kind, String grant) {
        if (grant != null) throw Error.GRANT_INVALID.failure();
        return identities.require(auth, kind);
    }
}
