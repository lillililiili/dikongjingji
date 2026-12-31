package com.lowaltitude.inspection.bootstrap.security;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.Optional;
import java.util.UUID;

import com.lowaltitude.inspection.bootstrap.api.GlobalExceptionHandler;
import com.lowaltitude.inspection.identity.application.account.AccountException;
import com.lowaltitude.inspection.identity.application.account.PhoneAccountService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class WechatMiniAppAuthenticationControllerTest {

    private static final UUID USER = UUID.fromString("4114c152-01db-4c77-8653-84ab332a57c8");

    private final WechatMiniAppPhoneResolver wechatPhones = mock(WechatMiniAppPhoneResolver.class);
    private final PhoneAccountService phones = mock(PhoneAccountService.class);
    private final AuthenticationService tokens = mock(AuthenticationService.class);
    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        mvc = MockMvcBuilders.standaloneSetup(new WechatMiniAppAuthenticationController(wechatPhones, phones, tokens))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    void returnsStandardLoginTokenPayloadOnSuccess() throws Exception {
        when(wechatPhones.resolvePhoneNumber("phone-code-1")).thenReturn("18158620439");
        when(phones.loginVerifiedPhone("18158620439")).thenReturn(new PhoneAccountService.PhoneLogin(USER, false));
        when(tokens.issueForVerifiedAccount(any(), any())).thenReturn(
                Optional.of(new AuthenticationService.LoginToken("jwt-token", 900, "refresh-token", 2_592_000)));

        mvc.perform(post("/api/v1/auth/wechat-miniapp/phone-login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"loginCode\":\"wx-login\",\"phoneCode\":\"phone-code-1\",\"device\":{\"platform\":\"MP_WEIXIN\"}}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.accessToken").value("jwt-token"))
                .andExpect(jsonPath("$.tokenType").value("Bearer"))
                .andExpect(jsonPath("$.expiresInSeconds").value(900))
                .andExpect(jsonPath("$.refreshToken").value("refresh-token"))
                .andExpect(jsonPath("$.refreshExpiresInSeconds").value(2_592_000))
                .andExpect(jsonPath("$.registered").value(false));
    }

    @Test
    void returnsBadRequestWhenPhoneCodeIsMissingOrRejected() throws Exception {
        mvc.perform(post("/api/v1/auth/wechat-miniapp/phone-login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"loginCode\":\"wx-login\",\"phoneCode\":\" \"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("WECHAT_PHONE_CODE_INVALID"));
        verifyNoInteractions(wechatPhones, phones, tokens);

        when(wechatPhones.resolvePhoneNumber("expired"))
                .thenThrow(new AccountException(AccountException.Error.WECHAT_PHONE_CODE_INVALID));
        mvc.perform(post("/api/v1/auth/wechat-miniapp/phone-login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"phoneCode\":\"expired\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("WECHAT_PHONE_CODE_INVALID"));
    }

    @Test
    void returnsServiceUnavailableWhenWechatAuthIsUnavailable() throws Exception {
        when(wechatPhones.resolvePhoneNumber("code-1"))
                .thenThrow(new AccountException(AccountException.Error.WECHAT_AUTH_UNAVAILABLE));

        mvc.perform(post("/api/v1/auth/wechat-miniapp/phone-login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"phoneCode\":\"code-1\"}"))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.code").value("WECHAT_AUTH_UNAVAILABLE"));
    }

    @Test
    void returnsUnauthorizedWhenAccountIsInactive() throws Exception {
        when(wechatPhones.resolvePhoneNumber("code-2")).thenReturn("18158620439");
        when(phones.loginVerifiedPhone("18158620439")).thenReturn(new PhoneAccountService.PhoneLogin(USER, false));
        when(tokens.issueForVerifiedAccount(any(), any())).thenReturn(Optional.empty());

        mvc.perform(post("/api/v1/auth/wechat-miniapp/phone-login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"phoneCode\":\"code-2\"}"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("COMMON_UNAUTHORIZED"));
    }
}
