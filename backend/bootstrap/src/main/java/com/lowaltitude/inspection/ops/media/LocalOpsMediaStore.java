package com.lowaltitude.inspection.ops.media;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;

/**
 * 运营端素材的本机文件实现，只给开发环境用（application-dev.yml 的 ops.media.local-dir）：模拟对象存储。
 * 地址是配置的 HTTPS 前缀加键。App 在本机开发时用公开展示图接口读取已发布的图片；运营仍可带登录预览自己的工作素材。
 * 只认 OpsMediaService 生成的键，解析后的路径必须落在配置目录里；先写临时文件再改名。
 */
public final class LocalOpsMediaStore implements OpsMediaStore {

    private final Path root;
    private final String publicBaseUrl;

    public LocalOpsMediaStore(Path root, String publicBaseUrl) {
        if (publicBaseUrl == null || !publicBaseUrl.startsWith("https://")) {
            throw new IllegalArgumentException("ops.media.public-base-url must be an https address");
        }
        this.root = root.toAbsolutePath().normalize();
        this.publicBaseUrl = publicBaseUrl.endsWith("/")
                ? publicBaseUrl.substring(0, publicBaseUrl.length() - 1)
                : publicBaseUrl;
    }

    @Override
    public void put(String key, Resource content, String contentType) {
        Path target = resolve(key);
        try {
            Files.createDirectories(target.getParent());
            Path temporary = Files.createTempFile(target.getParent(), ".upload-", ".tmp");
            try {
                try (var input = content.getInputStream()) {
                    long copied = Files.copy(input, temporary, StandardCopyOption.REPLACE_EXISTING);
                    if (copied != content.contentLength()) throw new IOException("incomplete upload");
                }
                Files.move(temporary, target, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            } finally {
                Files.deleteIfExists(temporary);
            }
        } catch (IOException failure) {
            throw new UnavailableException("local ops media was not written", failure);
        }
    }

    @Override
    public Resource read(String key) {
        try {
            return localResource(key);
        } catch (IOException failure) {
            throw new UnavailableException("local ops media was not read", failure);
        }
    }

    @Override
    public String publicUrl(String key) {
        resolve(key);
        return publicBaseUrl + "/" + key;
    }

    FileSystemResource localResource(String key) throws IOException {
        Path path = resolve(key);
        if (!Files.isRegularFile(path) || !path.toRealPath().startsWith(root.toRealPath())) {
            return null;
        }
        return new FileSystemResource(path);
    }

    Path resolve(String key) {
        if (key == null || !OpsMediaService.KEY.matcher(key).matches()) {
            throw new IllegalArgumentException("storage key is invalid");
        }
        Path target = root.resolve(key).normalize();
        if (!target.startsWith(root)) {
            throw new IllegalArgumentException("storage key is invalid");
        }
        return target;
    }
}
