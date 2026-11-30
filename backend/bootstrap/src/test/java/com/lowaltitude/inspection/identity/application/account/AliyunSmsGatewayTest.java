package com.lowaltitude.inspection.identity.application.account;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.URLDecoder;
import java.net.http.HttpClient;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/**
 * 在本机回环的随机端口上起一个 JDK 自带的 HTTP 服务当假的 dysmsapi：记下收到的方法、查询串和头，按收到的内容重新算
 * ACS3-HMAC-SHA256 再和 Authorization 比对；签名算法本身另用官方文档“固定参数示例”的已知向量验证。
 */
class AliyunSmsGatewayTest {

    private static final String KEY_ID = "LTAI5tTestKeyId";
    private static final String KEY_SECRET = "TestSecretDoNotLog";
    private static final Instant AT = Instant.parse("2026-11-30T08:00:00Z");

    private HttpServer server;
    private final List<Received> received = Collections.synchronizedList(new ArrayList<>());
    private volatile int status = 200;
    private volatile String answer = "{\"Code\":\"OK\",\"Message\":\"OK\",\"BizId\":\"900000000000000001^0\",\"RequestId\":\"r-1\"}";

    @BeforeEach
    void start() throws Exception {
        server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        server.createContext("/", this::handle);
        server.start();
    }

    @AfterEach
    void stop() {
        server.stop(0);
    }

    private void handle(HttpExchange exchange) throws java.io.IOException {
        Map<String, String> headers = new TreeMap<>();
        exchange.getRequestHeaders().forEach((name, values) -> headers.put(name.toLowerCase(), values.getFirst()));
        received.add(new Received(exchange.getRequestMethod(), exchange.getRequestURI(),
                exchange.getRequestBody().readAllBytes(), headers));
        byte[] body = answer.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().add("Content-Type", "application/json");
        exchange.sendResponseHeaders(status, body.length);
        try (OutputStream out = exchange.getResponseBody()) {
            out.write(body);
        }
    }

    private AliyunSmsGateway gateway() {
        URI endpoint = URI.create("http://" + server.getAddress().getHostString() + ":" + server.getAddress().getPort());
        AliyunSmsGateway.Settings settings = AliyunSmsGateway.Settings.of(KEY_ID, KEY_SECRET, "低空平台", "SMS_100001",
                endpoint.toString());
        return new AliyunSmsGateway(settings, HttpClient.newHttpClient(), Clock.fixed(AT, ZoneOffset.UTC), () -> "nonce0001");
    }

    @Test
    void sendsTheTemplateWithTheCodeAndASignatureTheServerCanVerify() {
        gateway().send("13800138000", "验证码 123456，5 分钟内有效，用于登录。请勿告诉他人。");

        assertThat(received).hasSize(1);
        Received request = received.getFirst();
        assertThat(request.method()).isEqualTo("POST");
        assertThat(request.body()).isEmpty();
        assertThat(request.uri().getPath()).isEqualTo("/");
        Map<String, String> query = request.query();
        assertThat(query).containsOnlyKeys("PhoneNumbers", "SignName", "TemplateCode", "TemplateParam");
        assertThat(query).containsEntry("PhoneNumbers", "13800138000")
                .containsEntry("SignName", "低空平台")
                .containsEntry("TemplateCode", "SMS_100001")
                .containsEntry("TemplateParam", "{\"code\":\"123456\"}");
        // 查询串按名排序、RFC 3986 编码（引号是 %22，中文按 UTF-8 逐字节编码）。
        assertThat(request.uri().getRawQuery()).startsWith("PhoneNumbers=13800138000&SignName=%E4%BD%8E%E7%A9%BA%E5%B9%B3%E5%8F%B0"
                + "&TemplateCode=SMS_100001&TemplateParam=%7B%22code%22%3A%22123456%22%7D");

        Map<String, String> headers = request.headers();
        assertThat(headers).containsEntry("x-acs-action", "SendSms")
                .containsEntry("x-acs-version", "2017-05-25")
                .containsEntry("x-acs-date", "2026-11-30T08:00:00Z")
                .containsEntry("x-acs-signature-nonce", "nonce0001")
                .containsEntry("x-acs-content-sha256", AliyunSmsGateway.Signer.EMPTY_PAYLOAD_SHA256);
        assertThat(headers.get("host")).isEqualTo(server.getAddress().getHostString() + ":" + server.getAddress().getPort());

        // 服务端按真正收到的头和查询串重算签名：签到的头就是 host 和全部 x-acs-*。
        TreeMap<String, String> signed = new TreeMap<>();
        headers.forEach((name, value) -> {
            if (name.equals("host") || name.startsWith("x-acs-")) {
                signed.put(name, value);
            }
        });
        String expected = AliyunSmsGateway.Signer.authorization("POST", "/", request.uri().getRawQuery(), signed,
                AliyunSmsGateway.Signer.EMPTY_PAYLOAD_SHA256, KEY_ID, KEY_SECRET);
        assertThat(headers.get("authorization")).isEqualTo(expected)
                .startsWith("ACS3-HMAC-SHA256 Credential=" + KEY_ID
                        + ",SignedHeaders=host;x-acs-action;x-acs-content-sha256;x-acs-date;x-acs-signature-nonce;x-acs-version,Signature=")
                .doesNotContain(KEY_SECRET);
    }

    /** 官方文档《请求结构和签名机制》“固定参数示例”的向量：同样的输入必须得到文档写的签名。 */
    @Test
    void signatureMatchesTheOfficialDocumentationExample() {
        TreeMap<String, String> headers = new TreeMap<>(Map.of(
                "host", "ecs.cn-shanghai.aliyuncs.com",
                "x-acs-action", "RunInstances",
                "x-acs-version", "2014-05-26",
                "x-acs-date", "2023-10-26T10:22:32Z",
                "x-acs-signature-nonce", "3156853299f313e23d1673dc12e1703d",
                "x-acs-content-sha256", AliyunSmsGateway.Signer.EMPTY_PAYLOAD_SHA256));
        String canonicalQuery = AliyunSmsGateway.Signer.canonicalQuery(Map.of(
                "RegionId", "cn-shanghai",
                "ImageId", "win2019_1809_x64_dtc_zh-cn_40G_alibase_20230811.vhd"));
        assertThat(canonicalQuery)
                .isEqualTo("ImageId=win2019_1809_x64_dtc_zh-cn_40G_alibase_20230811.vhd&RegionId=cn-shanghai");

        String canonicalRequest = AliyunSmsGateway.Signer.canonicalRequest("POST", "/", canonicalQuery, headers,
                AliyunSmsGateway.Signer.EMPTY_PAYLOAD_SHA256);
        assertThat(AliyunSmsGateway.Signer.sha256Hex(canonicalRequest.getBytes(StandardCharsets.UTF_8)))
                .isEqualTo("7ea06492da5221eba5297e897ce16e55f964061054b7695beedaac1145b1e259");

        String authorization = AliyunSmsGateway.Signer.authorization("POST", "/", canonicalQuery, headers,
                AliyunSmsGateway.Signer.EMPTY_PAYLOAD_SHA256, "YourAccessKeyId", "YourAccessKeySecret");
        assertThat(authorization).isEqualTo("ACS3-HMAC-SHA256 Credential=YourAccessKeyId,"
                + "SignedHeaders=host;x-acs-action;x-acs-content-sha256;x-acs-date;x-acs-signature-nonce;x-acs-version,"
                + "Signature=06563a9e1b43f5dfe96b81484da74bceab24a1d853912eee15083a6f0f3283c0");
    }

    @Test
    void encodesLikeTheDocumentationAsks() {
        assertThat(AliyunSmsGateway.Signer.encode("a b*c~d/e\"f")).isEqualTo("a%20b%2Ac~d%2Fe%22f");
    }

    @Test
    void aResponseWhoseCodeIsNotOkIsAFailure() {
        answer = "{\"Code\":\"isv.BUSINESS_LIMIT_CONTROL\",\"Message\":\"触发分钟级流控\",\"RequestId\":\"r-2\"}";

        assertThatThrownBy(() -> gateway().send("13800138000", "验证码 654321，5 分钟内有效，用于登录。请勿告诉他人。"))
                .isInstanceOf(AccountPorts.SmsUnavailableException.class)
                .hasMessageContaining("isv.BUSINESS_LIMIT_CONTROL")
                .satisfies(failure -> assertThat(failure.getMessage())
                        .doesNotContain("654321").doesNotContain("13800138000").doesNotContain(KEY_SECRET));
        assertThat(received).hasSize(1);
    }

    @Test
    void aNonJsonOrErrorStatusIsAFailure() {
        status = 403;
        answer = "<html>forbidden</html>";

        assertThatThrownBy(() -> gateway().send("13800138000", "验证码 654321，5 分钟内有效，用于登录。请勿告诉他人。"))
                .isInstanceOf(AccountPorts.SmsUnavailableException.class);
    }

    @Test
    void onlyMainlandMobileNumbersAreSent() {
        AliyunSmsGateway gateway = gateway();
        for (String phone : new String[]{"+8613800138000", "8613800138000", "1380013800", "23800138000", "", "852-91234567"}) {
            assertThatThrownBy(() -> gateway.send(phone, "验证码 123456，5 分钟内有效，用于登录。请勿告诉他人。"))
                    .isInstanceOf(AccountPorts.SmsUnavailableException.class);
        }
        assertThatThrownBy(() -> gateway.send(null, "验证码 123456，5 分钟内有效，用于登录。请勿告诉他人。"))
                .isInstanceOf(AccountPorts.SmsUnavailableException.class);
        assertThat(received).isEmpty();
    }

    @Test
    void contentWithoutACodeIsNotSent() {
        AliyunSmsGateway gateway = gateway();
        for (String content : new String[]{"你好", "验证码 abc", "验证码 123", null}) {
            assertThatThrownBy(() -> gateway.send("13800138000", content))
                    .isInstanceOf(AccountPorts.SmsUnavailableException.class);
        }
        assertThat(received).isEmpty();
    }

    @Test
    void settingsDoNotPrintTheSecret() {
        AliyunSmsGateway.Settings settings = AliyunSmsGateway.Settings.of(KEY_ID, KEY_SECRET, "签名", "SMS_1",
                "https://dysmsapi.aliyuncs.com");
        assertThat(settings.toString()).doesNotContain(KEY_SECRET).doesNotContain(KEY_ID);
        assertThat(settings.endpoint()).isEqualTo(URI.create("https://dysmsapi.aliyuncs.com"));
    }

    private record Received(String method, URI uri, byte[] body, Map<String, String> headers) {

        Map<String, String> query() {
            Map<String, String> decoded = new LinkedHashMap<>();
            for (String pair : uri.getRawQuery().split("&")) {
                int eq = pair.indexOf('=');
                decoded.put(URLDecoder.decode(pair.substring(0, eq), StandardCharsets.UTF_8),
                        URLDecoder.decode(pair.substring(eq + 1), StandardCharsets.UTF_8));
            }
            return decoded;
        }
    }
}
