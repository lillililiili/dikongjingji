package com.lowaltitude.inspection.bootstrap.infrastructure.tencent;

import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.InvalidKeyException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

/**
 * 腾讯云 API 3.0 的 TC3-HMAC-SHA256 签名（直播 DropLiveStream、内容安全 TextModeration 都用它），照腾讯云公开文档实现，
 * 只用 JDK，不引 SDK（AGENTS.md §14）。这里只算签名头，不发请求；密钥不出现在返回值和异常消息里。
 *
 * <p>请求固定为 POST、路径 /、无查询串、JSON 请求体；签的头是 content-type、host、x-tc-action（值和真正发出去的一致）。
 */
public final class TencentCloudSigner {

    public static final String ALGORITHM = "TC3-HMAC-SHA256";
    public static final String CONTENT_TYPE = "application/json; charset=utf-8";
    static final String SIGNED_HEADERS = "content-type;host;x-tc-action";

    private static final DateTimeFormatter DATE = DateTimeFormatter.ofPattern("yyyy-MM-dd").withZone(ZoneOffset.UTC);

    private TencentCloudSigner() {
    }

    /** API 密钥。toString 不输出 secretKey。 */
    public record Credentials(String secretId, String secretKey) {

        public Credentials {
            if (secretId == null || secretId.isBlank() || secretKey == null || secretKey.isBlank()) {
                throw new IllegalArgumentException("secret id and secret key are required");
            }
            secretId = secretId.trim();
            secretKey = secretKey.trim();
        }

        @Override
        public String toString() {
            return "Credentials[secretId=" + secretId + ", secretKey=<redacted>]";
        }
    }

    /**
     * 算一次调用要带的全部请求头（含 Authorization）。endpoint 是接口地址（只用主机和端口），service 是产品名
     * （live、tms），region 为空时不带 X-TC-Region。
     */
    public static Map<String, String> headers(URI endpoint, String service, String version, String action,
                                              String region, byte[] body, Instant at, Credentials credentials) {
        String host = hostHeader(endpoint);
        long timestamp = at.getEpochSecond();
        String canonicalRequest = "POST\n/\n\n"
                + "content-type:" + CONTENT_TYPE + "\n"
                + "host:" + host + "\n"
                + "x-tc-action:" + action.toLowerCase(Locale.ROOT) + "\n"
                + "\n" + SIGNED_HEADERS + "\n"
                + sha256Hex(body);
        String scope = DATE.format(at) + "/" + service + "/tc3_request";
        String stringToSign = ALGORITHM + "\n" + timestamp + "\n" + scope + "\n"
                + sha256Hex(canonicalRequest.getBytes(StandardCharsets.UTF_8));
        byte[] key = hmac(("TC3" + credentials.secretKey()).getBytes(StandardCharsets.UTF_8), DATE.format(at));
        key = hmac(key, service);
        key = hmac(key, "tc3_request");
        String signature = HexFormat.of().formatHex(hmac(key, stringToSign));

        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("Content-Type", CONTENT_TYPE);
        headers.put("X-TC-Action", action);
        headers.put("X-TC-Version", version);
        headers.put("X-TC-Timestamp", Long.toString(timestamp));
        if (region != null && !region.isBlank()) {
            headers.put("X-TC-Region", region.trim());
        }
        headers.put("Authorization", ALGORITHM + " Credential=" + credentials.secretId() + "/" + scope
                + ", SignedHeaders=" + SIGNED_HEADERS + ", Signature=" + signature);
        return headers;
    }

    /** 发请求时 Host 头的值：主机名，端口写明时带端口（JDK HttpClient 也是这样发的）。 */
    public static String hostHeader(URI uri) {
        String host = uri.getHost();
        if (host == null) {
            throw new IllegalArgumentException("endpoint has no host");
        }
        return uri.getPort() == -1 ? host.toLowerCase(Locale.ROOT) : host.toLowerCase(Locale.ROOT) + ":" + uri.getPort();
    }

    public static String sha256Hex(byte[] content) {
        return digestHex("SHA-256", content);
    }

    /** 腾讯云直播的推流鉴权（txSecret）和事件回调签名（sign）用的是 MD5 的小写十六进制。 */
    public static String md5Hex(String content) {
        return digestHex("MD5", content.getBytes(StandardCharsets.UTF_8));
    }

    private static String digestHex(String algorithm, byte[] content) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance(algorithm).digest(content));
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    private static byte[] hmac(byte[] key, String data) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(key, "HmacSHA256"));
            return mac.doFinal(data.getBytes(StandardCharsets.UTF_8));
        } catch (NoSuchAlgorithmException | InvalidKeyException impossible) {
            throw new IllegalStateException(impossible);
        }
    }
}
