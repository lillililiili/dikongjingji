package com.lowaltitude.inspection.bootstrap.infrastructure.aliyun;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpRequest;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.HexFormat;
import java.util.Locale;
import java.util.Map;
import java.util.TreeMap;
import java.util.stream.Collectors;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

/** 阿里云 OpenAPI V3 签名（ACS3-HMAC-SHA256），短信和内容安全共用。 */
public final class AliyunRpcSigner {

    private static final String ALGORITHM = "ACS3-HMAC-SHA256";
    public static final String EMPTY_PAYLOAD_SHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
    private static final DateTimeFormatter ACS_DATE =
            DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss'Z'").withZone(ZoneOffset.UTC);

    private AliyunRpcSigner() {
    }

    /** RPC 风格：参数在查询串，POST 空请求体。extraHeaders 是 x-acs-action、x-acs-version 等。 */
    public static HttpRequest signedPost(URI endpoint, Map<String, String> query, Map<String, String> extraHeaders,
                                         String accessKeyId, String accessKeySecret, Instant at, String nonce, Duration timeout) {
        return signedPost(endpoint, canonicalQuery(query), null, extraHeaders,
                accessKeyId, accessKeySecret, at, nonce, timeout);
    }

    /** Green 的 RPC 表单必须按实际发送的 UTF-8 字节签名，查询串为空。 */
    public static HttpRequest signedFormPost(URI endpoint, Map<String, String> form, Map<String, String> extraHeaders,
                                             String accessKeyId, String accessKeySecret, Instant at, String nonce, Duration timeout) {
        byte[] body = canonicalQuery(form).getBytes(StandardCharsets.UTF_8);
        return signedPost(endpoint, "", body, extraHeaders, accessKeyId, accessKeySecret, at, nonce, timeout);
    }

    private static HttpRequest signedPost(URI endpoint, String canonicalQuery, byte[] body, Map<String, String> extraHeaders,
                                          String accessKeyId, String accessKeySecret, Instant at, String nonce, Duration timeout) {
        String payloadHash = body == null ? EMPTY_PAYLOAD_SHA256 : sha256Hex(body);
        TreeMap<String, String> headers = new TreeMap<>();
        extraHeaders.forEach((name, value) -> headers.put(name.toLowerCase(Locale.ROOT), value.trim()));
        if (body != null) {
            headers.put("content-type", "application/x-www-form-urlencoded");
        }
        headers.put("host", hostHeader(endpoint));
        headers.put("x-acs-date", ACS_DATE.format(at));
        headers.put("x-acs-signature-nonce", nonce);
        headers.put("x-acs-content-sha256", payloadHash);
        String authorization = authorization("POST", "/", canonicalQuery, headers, payloadHash,
                accessKeyId, accessKeySecret);
        URI uri = endpoint.resolve(canonicalQuery.isEmpty() ? "/" : "/?" + canonicalQuery);
        HttpRequest.Builder builder = HttpRequest.newBuilder(uri)
                .timeout(timeout)
                .POST(body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofByteArray(body))
                .header("Authorization", authorization);
        headers.forEach((name, value) -> {
            if (!"host".equals(name)) { // Host 由 HttpClient 自己带
                builder.header(name, value);
            }
        });
        return builder.build();
    }

    public static String authorization(String method, String canonicalUri, String canonicalQuery,
                                       TreeMap<String, String> lowerCaseHeaders, String payloadHash,
                                       String accessKeyId, String accessKeySecret) {
        String signedHeaders = String.join(";", lowerCaseHeaders.keySet());
        String canonicalRequest = canonicalRequest(method, canonicalUri, canonicalQuery, lowerCaseHeaders, payloadHash);
        String stringToSign = ALGORITHM + "\n" + sha256Hex(canonicalRequest.getBytes(StandardCharsets.UTF_8));
        String signature = HexFormat.of().formatHex(hmacSha256(accessKeySecret.getBytes(StandardCharsets.UTF_8), stringToSign));
        return ALGORITHM + " Credential=" + accessKeyId + ",SignedHeaders=" + signedHeaders + ",Signature=" + signature;
    }

    public static String canonicalRequest(String method, String canonicalUri, String canonicalQuery,
                                          TreeMap<String, String> lowerCaseHeaders, String payloadHash) {
        StringBuilder canonicalHeaders = new StringBuilder();
        lowerCaseHeaders.forEach((name, value) -> canonicalHeaders.append(name).append(':').append(value.trim()).append('\n'));
        return method + "\n" + canonicalUri + "\n" + canonicalQuery + "\n" + canonicalHeaders + "\n"
                + String.join(";", lowerCaseHeaders.keySet()) + "\n" + payloadHash;
    }

    /** 按参数名排序，名和值都按 RFC 3986 编码（+ → %20，* → %2A，%7E → ~）。 */
    public static String canonicalQuery(Map<String, String> query) {
        return new TreeMap<>(query).entrySet().stream()
                .map(entry -> encode(entry.getKey()) + "=" + encode(entry.getValue() == null ? "" : entry.getValue()))
                .collect(Collectors.joining("&"));
    }

    public static String encode(String value) {
        return URLEncoder.encode(value, StandardCharsets.UTF_8)
                .replace("+", "%20").replace("*", "%2A").replace("%7E", "~");
    }

    private static String hostHeader(URI uri) {
        int port = uri.getPort();
        boolean defaultPort = port == -1
                || ("https".equalsIgnoreCase(uri.getScheme()) && port == 443)
                || ("http".equalsIgnoreCase(uri.getScheme()) && port == 80);
        return defaultPort ? uri.getHost() : uri.getHost() + ":" + port;
    }

    public static String sha256Hex(byte[] content) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(content));
        } catch (NoSuchAlgorithmException missing) {
            throw new IllegalStateException("SHA-256 unavailable", missing);
        }
    }

    private static byte[] hmacSha256(byte[] key, String data) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(key, "HmacSHA256"));
            return mac.doFinal(data.getBytes(StandardCharsets.UTF_8));
        } catch (java.security.GeneralSecurityException failure) {
            throw new IllegalStateException("HmacSHA256 unavailable", failure);
        }
    }
}
