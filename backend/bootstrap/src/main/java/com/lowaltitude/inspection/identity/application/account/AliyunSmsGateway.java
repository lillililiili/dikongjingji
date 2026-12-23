package com.lowaltitude.inspection.identity.application.account;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.util.Map;
import java.util.TreeMap;
import java.util.UUID;
import java.util.function.Supplier;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.lowaltitude.inspection.bootstrap.infrastructure.aliyun.AliyunRpcSigner;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * 阿里云短信服务（Dysmsapi）的验证码发送适配器：identity.sms.provider = aliyun 时装配。
 *
 * <p>调 {@code SendSms}（RPC 风格，版本 2017-05-25）：请求参数放查询串，POST 空请求体；用 JDK HttpClient 和
 * javax.crypto 自己签名，不加 SDK。签名按阿里云 OpenAPI 开发者门户《请求结构和签名机制》的 V3 签名（ACS3-HMAC-SHA256，
 * https://help.aliyun.com/zh/sdk/product-overview/v3-request-structure-and-signature ）六步做：
 * <ol>
 *   <li>CanonicalRequest = 方法、CanonicalURI（RPC 为 /）、按名排序并 RFC 3986 编码的查询串、小写且排序的
 *       host / content-type / x-acs-* 头（每行 name:value）、分号连接的 SignedHeaders、请求体 SHA-256 十六进制，六段用换行连接；</li>
 *   <li>StringToSign = "ACS3-HMAC-SHA256" + 换行 + HexEncode(SHA256(CanonicalRequest))；</li>
 *   <li>Signature = HexEncode(HMAC-SHA256(AccessKeySecret, StringToSign))；</li>
 *   <li>Authorization: ACS3-HMAC-SHA256 Credential=AccessKeyId,SignedHeaders=...,Signature=...。</li>
 * </ol>
 * {@link AliyunRpcSigner} 用文档“固定参数示例”的向量做了测试。
 *
 * <p>阿里云短信只按审核过的模板发，不发自由文本：从 {@link SmsCodeService} 固定格式的内容里取出验证码，填进模板变量
 * {@code code}。只发大陆 11 位手机号。日志和异常里不出现 AccessKey、签名、完整手机号和验证码。
 */
public final class AliyunSmsGateway implements AccountPorts.SmsGateway {

    private static final Logger LOG = LoggerFactory.getLogger(AliyunSmsGateway.class);
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final Pattern CODE_IN_CONTENT = Pattern.compile("验证码 (\\d{4,8})");
    private static final Pattern MAINLAND_PHONE = Pattern.compile("^1\\d{10}$");
    private static final Duration TIMEOUT = Duration.ofSeconds(5);
    static final String ACTION = "SendSms";
    static final String VERSION = "2017-05-25";
    static final String TEMPLATE_VARIABLE = "code";

    private final Settings settings;
    private final HttpClient http;
    private final Clock clock;
    private final Supplier<String> nonces;

    public AliyunSmsGateway(Settings settings) {
        this(settings, HttpClient.newBuilder()
                .version(HttpClient.Version.HTTP_1_1)
                .connectTimeout(TIMEOUT)
                .followRedirects(HttpClient.Redirect.NEVER)
                .build(), Clock.systemUTC(), () -> UUID.randomUUID().toString().replace("-", ""));
    }

    AliyunSmsGateway(Settings settings, HttpClient http, Clock clock, Supplier<String> nonces) {
        this.settings = settings;
        this.http = http;
        this.clock = clock;
        this.nonces = nonces;
    }

    @Override
    public void send(String phone, String content) {
        if (phone == null || !MAINLAND_PHONE.matcher(phone).matches()) {
            LOG.warn("[aliyun-sms] not a mainland mobile number, not sent: {}", PhoneNumbers.mask(phone));
            throw new AccountPorts.SmsUnavailableException("aliyun sms only supports mainland mobile numbers");
        }
        Matcher matcher = content == null ? null : CODE_IN_CONTENT.matcher(content);
        if (matcher == null || !matcher.find()) {
            LOG.warn("[aliyun-sms] no verification code in content, not sent to {}", PhoneNumbers.mask(phone));
            throw new AccountPorts.SmsUnavailableException("sms content has no verification code to fill the template");
        }
        String templateParam = "{\"" + TEMPLATE_VARIABLE + "\":\"" + matcher.group(1) + "\"}";
        Map<String, String> query = new TreeMap<>();
        query.put("PhoneNumbers", phone);
        query.put("SignName", settings.signName());
        query.put("TemplateCode", settings.templateCode());
        query.put("TemplateParam", templateParam);

        HttpRequest request = AliyunRpcSigner.signedPost(settings.endpoint(), query, Map.of(
                "x-acs-action", ACTION, "x-acs-version", VERSION),
                settings.accessKeyId(), settings.accessKeySecret(), clock.instant(), nonces.get(), TIMEOUT);
        HttpResponse<String> response;
        try {
            response = http.send(request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        } catch (IOException failure) {
            LOG.warn("[aliyun-sms] request failed for {}: {}", PhoneNumbers.mask(phone), failure.getClass().getSimpleName());
            throw new AccountPorts.SmsUnavailableException("aliyun sms request failed");
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            throw new AccountPorts.SmsUnavailableException("aliyun sms request interrupted");
        }
        Result result = Result.parse(response.body());
        if (response.statusCode() / 100 == 2 && "OK".equals(result.code())) {
            LOG.info("[aliyun-sms] sent to {} bizId={} requestId={}", PhoneNumbers.mask(phone), result.bizId(), result.requestId());
            return;
        }
        LOG.warn("[aliyun-sms] rejected for {}: http={} code={} message={} requestId={}", PhoneNumbers.mask(phone),
                response.statusCode(), result.code(), result.message(), result.requestId());
        throw new AccountPorts.SmsUnavailableException("aliyun sms rejected: " + result.code());
    }

    /** 应答 JSON 里的 Code / Message / BizId / RequestId；解不出来时 Code 记为 HTTP 状态，不抛。 */
    record Result(String code, String message, String bizId, String requestId) {

        static Result parse(String body) {
            try {
                JsonNode node = JSON.readTree(body == null ? "" : body);
                if (node == null || !node.isObject()) {
                    return new Result("UNPARSEABLE_RESPONSE", null, null, null);
                }
                return new Result(text(node, "Code"), text(node, "Message"), text(node, "BizId"), text(node, "RequestId"));
            } catch (IOException | RuntimeException failure) {
                return new Result("UNPARSEABLE_RESPONSE", null, null, null);
            }
        }

        private static String text(JsonNode node, String field) {
            JsonNode value = node.get(field);
            return value == null || value.isNull() ? null : value.asText();
        }
    }

    /** 配置；provider = aliyun 时四项都要填，少一项启动失败，异常消息只说配置名。 */
    public record Settings(String accessKeyId, String accessKeySecret, String signName, String templateCode, URI endpoint) {

        public static Settings of(String accessKeyId, String accessKeySecret, String signName, String templateCode,
                                  String endpoint) {
            require(accessKeyId, "identity.sms.aliyun.access-key-id");
            require(accessKeySecret, "identity.sms.aliyun.access-key-secret");
            require(signName, "identity.sms.aliyun.sign-name");
            require(templateCode, "identity.sms.aliyun.template-code");
            require(endpoint, "identity.sms.aliyun.endpoint");
            URI uri;
            try {
                uri = URI.create(endpoint.trim());
            } catch (IllegalArgumentException malformed) {
                throw new IllegalStateException("identity.sms.aliyun.endpoint 不是合法的 http(s) 地址");
            }
            if (uri.getHost() == null || !"https".equalsIgnoreCase(uri.getScheme()) && !"http".equalsIgnoreCase(uri.getScheme())) {
                throw new IllegalStateException("identity.sms.aliyun.endpoint 不是合法的 http(s) 地址");
            }
            return new Settings(accessKeyId.trim(), accessKeySecret, signName.trim(), templateCode.trim(), uri);
        }

        private static void require(String value, String key) {
            if (value == null || value.isBlank()) {
                throw new IllegalStateException("identity.sms.provider=aliyun 但 " + key + " 没有配置");
            }
        }

        @Override
        public String toString() {
            return "Settings[endpoint=" + endpoint + ", signName=" + signName + ", templateCode=" + templateCode + "]";
        }
    }
}
