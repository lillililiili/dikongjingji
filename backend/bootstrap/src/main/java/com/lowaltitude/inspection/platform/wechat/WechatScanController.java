package com.lowaltitude.inspection.platform.wechat;

import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class WechatScanController {
    private final WechatScanTicket tickets;
    private final Set<String> pages;

    public WechatScanController(WechatScanTicket tickets,
            @Value("${platform.wechat-scan.page-urls:}") String pageUrls) {
        this.tickets = tickets;
        this.pages = Arrays.stream(pageUrls.split(",")).map(String::trim)
                .filter(page -> !page.isEmpty()).collect(Collectors.toUnmodifiableSet());
    }

    public record Page(String url) {}
    public record Config(String appId, long timestamp, String nonceStr, String signature) {}

    @PostMapping("/api/v1/platform/wechat/js-sdk")
    public ResponseEntity<Config> configure(@RequestBody Page page) {
        String url = page.url();
        String ticket = allowed(url) ? tickets.current() : null;
        if (ticket == null) return ResponseEntity.noContent().cacheControl(CacheControl.noStore()).build();

        long time = Instant.now().getEpochSecond();
        String nonce = UUID.randomUUID().toString().replace("-", "");
        String fields = "jsapi_ticket=" + ticket + "&noncestr=" + nonce + "&timestamp=" + time + "&url=" + url;
        try {
            // 微信 JS-SDK 规定使用原始页面 URL 和 SHA-1。不要解码或重排查询参数。
            byte[] digest = MessageDigest.getInstance("SHA-1").digest(fields.getBytes(StandardCharsets.UTF_8));
            return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                    .body(new Config(tickets.appId(), time, nonce, HexFormat.of().formatHex(digest)));
        } catch (NoSuchAlgorithmException unsupported) {
            throw new IllegalStateException(unsupported);
        }
    }

    private boolean allowed(String url) {
        if (url == null || url.length() > 2048 || url.contains("#")) return false;
        try {
            URI uri = URI.create(url);
            return "https".equals(uri.getScheme()) && uri.getHost() != null && uri.getRawUserInfo() == null
                    && pages.contains(url.split("\\?", 2)[0]);
        } catch (IllegalArgumentException malformed) {
            return false;
        }
    }
}
