package com.lowaltitude.inspection.identity.application.account;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import java.io.IOException;
import java.net.URLDecoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.stream.Collectors;

import com.lowaltitude.inspection.identity.infrastructure.persistence.AccountMapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.ArgumentCaptor;
import org.mockito.ArgumentMatchers;

class AliyunPnvsTestSmsGatewayTest {

    private static final String PHONE = "13900001111";
    private static final String LOGIN = "验证码 000042，5 分钟内有效，用于登录。请勿告诉他人。";
    @TempDir Path temp;
    private final HttpClient http = mock(HttpClient.class);

    private AliyunPnvsTestSmsGateway gateway() {
        return new AliyunPnvsTestSmsGateway("test-id", "test-secret", "test-token", "测试签名", PHONE,
                temp.resolve("attempt").toString(), http);
    }

    @SuppressWarnings("unchecked")
    private void respond(int status, String body) throws Exception {
        HttpResponse<String> response = mock(HttpResponse.class);
        when(response.statusCode()).thenReturn(status);
        when(response.body()).thenReturn(body);
        when(http.send(any(), ArgumentMatchers.<HttpResponse.BodyHandler<String>>any())).thenReturn(response);
    }

    @Test
    void loginSendsExactlyTheCodeHashedByTheApplicationWithTheGiftedTemplate() throws Exception {
        respond(200, "{\"Code\":\"OK\",\"Success\":true}");
        var clock = Clock.fixed(Instant.EPOCH, ZoneOffset.UTC);
        var mapper = mock(AccountMapper.class);
        var random = mock(SecureRandom.class);
        when(random.nextInt(1_000_000)).thenReturn(42);
        var service = new SmsCodeService(mapper, gateway(), clock, random);
        service.send(PHONE, SmsCodeService.LOGIN, null);
        var now = clock.instant().atOffset(ZoneOffset.UTC);
        verify(mapper).insertSmsCode(PHONE, "LOGIN", null, SmsCodeService.hash(PHONE, "LOGIN", "000042"),
                now, now.plusMinutes(5));
        var capture = ArgumentCaptor.forClass(HttpRequest.class);
        verify(http).send(capture.capture(), any());
        var request = capture.getValue();
        assertThat(request.method()).isEqualTo("POST");
        assertThat(request.uri().getScheme()).isEqualTo("https");
        assertThat(request.uri().getHost()).isEqualTo("dypnsapi.aliyuncs.com");
        assertThat(request.headers().firstValue("x-acs-action")).contains("SendSmsVerifyCode");
        assertThat(request.headers().firstValue("x-acs-version")).contains("2017-05-25");
        assertThat(request.headers().firstValue("x-acs-security-token")).contains("test-token");
        assertThat(request.headers().firstValue("Authorization").orElseThrow()).contains("x-acs-security-token");
        var query = Arrays.stream(request.uri().getRawQuery().split("&")).map(pair -> pair.split("=", 2))
                .collect(Collectors.toMap(pair -> pair[0], pair -> URLDecoder.decode(pair[1], StandardCharsets.UTF_8)));
        assertThat(query).containsEntry("PhoneNumber", PHONE).containsEntry("SignName", "测试签名")
                .containsEntry("TemplateCode", "100001").containsEntry("TemplateParam", "{\"code\":\"000042\",\"min\":\"5\"}")
                .containsEntry("ValidTime", "300").containsEntry("ReturnVerifyCode", "false").containsEntry("AutoRetry", "0");
        assertThat(temp.resolve("attempt")).isEmptyFile();
    }

    @Test
    void otherNumbersAndOtherPurposesNeverReachTheNetworkOrUseTheAttempt() {
        var gateway = gateway();
        assertThatThrownBy(() -> gateway.send("13900002222", LOGIN)).isInstanceOf(AccountPorts.SmsUnavailableException.class);
        assertThatThrownBy(() -> gateway.send(PHONE, LOGIN.replace("登录", "导出个人信息")))
                .isInstanceOf(AccountPorts.SmsUnavailableException.class);
        assertThatThrownBy(() -> gateway.send(PHONE, LOGIN.replace("000042", "0000")))
                .isInstanceOf(AccountPorts.SmsUnavailableException.class);
        assertThat(temp.resolve("attempt")).doesNotExist();
        verifyNoInteractions(http);
    }

    @Test
    void concurrentRequestsAndFreshInstancesCannotRepeatAnUncertainDelivery() throws Exception {
        when(http.send(any(), any())).thenThrow(new IOException("simulated timeout"));
        try (var pool = Executors.newFixedThreadPool(4)) {
            var tasks = new ArrayList<Future<?>>();
            for (int i = 0; i < 8; i++) {
                tasks.add(pool.submit(() -> assertThatThrownBy(() -> gateway().send(PHONE, LOGIN))
                        .isInstanceOf(AccountPorts.SmsUnavailableException.class)));
            }
            for (var task : tasks) {
                task.get();
            }
        }
        assertThatThrownBy(() -> gateway().send(PHONE, LOGIN)).isInstanceOf(AccountPorts.SmsUnavailableException.class);
        verify(http).send(any(), any());
        assertThat(temp.resolve("attempt")).isEmptyFile();
    }

    @Test
    void providerFailureDoesNotLeakTheBodyAndConsumesTheAttempt() throws Exception {
        respond(200, "{\"Code\":\"OK\",\"Success\":false,\"Message\":\"000042\"}");
        assertThatThrownBy(() -> gateway().send(PHONE, LOGIN)).isInstanceOf(AccountPorts.SmsUnavailableException.class)
                .hasMessageNotContaining("000042");
        assertThatThrownBy(() -> gateway().send(PHONE, LOGIN)).isInstanceOf(AccountPorts.SmsUnavailableException.class);
        verify(http).send(any(), any());
    }
}
