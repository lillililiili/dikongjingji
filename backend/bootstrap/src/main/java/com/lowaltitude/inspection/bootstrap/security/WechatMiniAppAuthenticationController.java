package com.lowaltitude.inspection.bootstrap.security;

import com.lowaltitude.inspection.identity.application.account.AccountException;
import com.lowaltitude.inspection.identity.application.account.PhoneAccountService;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/** 微信小程序手机号快捷登录控制器：用 phoneCode 换取真实手机号后复用统一账号与令牌签发。 */
@RestController
public class WechatMiniAppAuthenticationController {

    private final WechatMiniAppPhoneResolver wechatPhones;
    private final PhoneAccountService phones;
    private final AuthenticationService tokens;

    public WechatMiniAppAuthenticationController(
            WechatMiniAppPhoneResolver wechatPhones,
            PhoneAccountService phones,
            AuthenticationService tokens
    ) {
        this.wechatPhones = wechatPhones;
        this.phones = phones;
        this.tokens = tokens;
    }

    @PostMapping("/api/v1/auth/wechat-miniapp/phone-login")
    @Transactional(noRollbackFor = AccountException.class)
    public PhoneAuthenticationController.PhoneLoginResponse phoneLogin(@RequestBody(required = false) WechatPhoneLoginRequest request) {
        if (request == null || request.phoneCode() == null || request.phoneCode().isBlank()) {
            throw new AccountException(AccountException.Error.WECHAT_PHONE_CODE_INVALID);
        }
        String phone = wechatPhones.resolvePhoneNumber(request.phoneCode());
        PhoneAccountService.PhoneLogin login = phones.loginVerifiedPhone(phone);
        AuthenticationService.LoginToken token = tokens.issueForVerifiedAccount(
                        login.userId(),
                        LoginDeviceRequest.toDevice(request.device())
                )
                .orElseThrow(() -> new AccountException(AccountException.Error.UNAUTHORIZED));
        return new PhoneAuthenticationController.PhoneLoginResponse(
                token.accessToken(),
                "Bearer",
                token.expiresInSeconds(),
                token.refreshToken(),
                token.refreshExpiresInSeconds(),
                login.registered()
        );
    }

    public record WechatPhoneLoginRequest(String loginCode, String phoneCode, LoginDeviceRequest device) {
    }
}
