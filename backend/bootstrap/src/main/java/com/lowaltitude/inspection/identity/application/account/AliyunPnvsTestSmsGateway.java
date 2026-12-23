package com.lowaltitude.inspection.identity.application.account;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.lowaltitude.inspection.bootstrap.infrastructure.aliyun.AliyunRpcSigner;

/** 使用号码认证赠送的登录模板，在独立开发实例中向指定号码试发一次。 */
final class AliyunPnvsTestSmsGateway implements AccountPorts.SmsGateway {

    private static final URI ENDPOINT = URI.create("https://dypnsapi.aliyuncs.com");
    private static final Duration TIMEOUT = Duration.ofSeconds(5);
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final Pattern LOGIN_MESSAGE = Pattern.compile("验证码 ([0-9]{6})，5 分钟内有效，用于登录。请勿告诉他人。");

    private final String accessKeyId;
    private final String accessKeySecret;
    private final String securityToken;
    private final String signName;
    private final String testPhone;
    private final Path attemptFile;
    private final HttpClient http;

    AliyunPnvsTestSmsGateway(String keyId, String keySecret, String token, String sign, String phone, String marker) {
        this(keyId, keySecret, token, sign, phone, marker, HttpClient.newBuilder()
                .version(HttpClient.Version.HTTP_1_1).connectTimeout(TIMEOUT)
                .followRedirects(HttpClient.Redirect.NEVER).build());
    }

    AliyunPnvsTestSmsGateway(String keyId, String keySecret, String token, String sign, String phone, String marker,
                             HttpClient http) {
        if (keyId.isBlank() || keySecret.isBlank() || sign.isBlank()) {
            throw new IllegalStateException("号码认证测试需要 AccessKey 和赠送签名");
        }
        if (!PhoneNumbers.isValid(phone)) {
            throw new IllegalStateException("identity.sms.pnvs.test-phone 需要指定单个大陆手机号");
        }
        this.attemptFile = Path.of(marker);
        if (!attemptFile.isAbsolute() || attemptFile.getParent() == null || !Files.isDirectory(attemptFile.getParent())) {
            throw new IllegalStateException("identity.sms.pnvs.attempt-file 需要指定已有目录中的绝对文件路径");
        }
        this.accessKeyId = keyId;
        this.accessKeySecret = keySecret;
        this.securityToken = token;
        this.signName = sign;
        this.testPhone = phone;
        this.http = http;
    }

    @Override
    public void send(String phone, String content) {
        var message = LOGIN_MESSAGE.matcher(content == null ? "" : content);
        if (!testPhone.equals(phone) || !message.matches()) {
            throw new AccountPorts.SmsUnavailableException("号码认证测试仅支持指定号码的登录验证码");
        }
        Map<String, String> query = Map.of("PhoneNumber", phone, "SignName", signName, "TemplateCode", "100001",
                "TemplateParam", "{\"code\":\"" + message.group(1) + "\",\"min\":\"5\"}",
                "ValidTime", "300", "ReturnVerifyCode", "false", "AutoRetry", "0");
        Map<String, String> headers = new HashMap<>();
        headers.put("x-acs-action", "SendSmsVerifyCode");
        headers.put("x-acs-version", AliyunSmsGateway.VERSION);
        if (!securityToken.isEmpty()) {
            headers.put("x-acs-security-token", securityToken);
        }
        HttpRequest request;
        try {
            request = AliyunRpcSigner.signedPost(ENDPOINT, query, headers, accessKeyId, accessKeySecret,
                    Instant.now(), UUID.randomUUID().toString(), TIMEOUT);
        } catch (IllegalArgumentException malformed) {
            throw new AccountPorts.SmsUnavailableException("号码认证请求参数无效");
        }
        try {
            // 即使上游超时也保留这份空文件；越过此处的请求可能已产生费用。
            Files.createFile(attemptFile);
        } catch (IOException failed) {
            throw new AccountPorts.SmsUnavailableException("未取得本次短信试发名额");
        }
        try {
            var response = http.send(request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            if (response.statusCode() / 100 == 2) {
                JsonNode reply = JSON.readTree(response.body());
                if (reply != null && "OK".equals(reply.path("Code").textValue()) && reply.path("Success").booleanValue()) {
                    return;
                }
            }
        } catch (IOException failure) {
            throw new AccountPorts.SmsUnavailableException("号码认证请求未获有效响应");
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            throw new AccountPorts.SmsUnavailableException("号码认证请求中断");
        }
        throw new AccountPorts.SmsUnavailableException("号码认证服务未接受本次试发");
    }
}
