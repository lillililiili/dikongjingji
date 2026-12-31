package com.lowaltitude.inspection.bootstrap.security;

import java.time.Clock;
import java.util.Map;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.lowaltitude.inspection.identity.application.account.AccountException;
import com.lowaltitude.inspection.identity.application.account.AccountException.Error;
import com.lowaltitude.inspection.identity.application.account.PhoneNumbers;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/** 小程序手机号登录。 */
public class HttpWechatMiniAppPhoneResolver implements WechatMiniAppPhoneResolver {
    private static final Logger log = LoggerFactory.getLogger(HttpWechatMiniAppPhoneResolver.class);
    private final WechatMiniAppClient client;

    public HttpWechatMiniAppPhoneResolver(WechatMiniAppProperties properties, ObjectMapper objectMapper, Clock clock) {
        this(new WechatMiniAppClient(properties, objectMapper, clock));
    }

    HttpWechatMiniAppPhoneResolver(WechatMiniAppClient client) {
        this.client = client;
    }

    @Override
    public String resolvePhoneNumber(String phoneCode) {
        String code = phoneCode == null ? "" : phoneCode.trim();
        if (code.isEmpty()) {
            throw new AccountException(Error.WECHAT_PHONE_CODE_INVALID);
        }
        JsonNode root = client.post("/wxa/business/getuserphonenumber", Map.of("code", code));
        int errcode = root.path("errcode").asInt(0);
        if (errcode == 40029 || errcode == 40163 || errcode == 40226) {
            log.warn("WeChat getuserphonenumber rejected code: errcode={}, errmsg={}",
                    errcode, root.path("errmsg").asText(""));
            throw new AccountException(Error.WECHAT_PHONE_CODE_INVALID);
        }
        if (errcode != 0) {
            log.warn("WeChat getuserphonenumber failed: errcode={}, errmsg={}",
                    errcode, root.path("errmsg").asText(""));
            throw new AccountException(Error.WECHAT_AUTH_UNAVAILABLE);
        }
        return extractMainlandPhone(root.path("phone_info"));
    }

    private static String extractMainlandPhone(JsonNode phoneInfo) {
        if (phoneInfo == null || phoneInfo.isMissingNode() || phoneInfo.isNull()) {
            throw new AccountException(Error.WECHAT_PHONE_CODE_INVALID);
        }
        String countryCode = phoneInfo.path("countryCode").asText("").trim();
        if (!countryCode.isEmpty() && !"86".equals(countryCode)) {
            throw new AccountException(Error.WECHAT_PHONE_CODE_INVALID);
        }
        String raw = phoneInfo.path("purePhoneNumber").asText("");
        if (raw.isBlank()) {
            raw = phoneInfo.path("phoneNumber").asText("");
        }
        String normalized = raw.replaceAll("[\\s-]+", "");
        if (normalized.startsWith("+86")) {
            normalized = normalized.substring(3);
        } else if (normalized.length() == 13 && normalized.startsWith("86")) {
            normalized = normalized.substring(2);
        }
        if (!PhoneNumbers.isValid(normalized)) {
            throw new AccountException(Error.WECHAT_PHONE_CODE_INVALID);
        }
        return normalized;
    }
}
