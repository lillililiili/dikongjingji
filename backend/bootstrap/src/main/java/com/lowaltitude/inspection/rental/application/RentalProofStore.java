package com.lowaltitude.inspection.rental.application;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Base64;
import java.util.UUID;
import javax.imageio.ImageIO;
import javax.imageio.stream.MemoryCacheImageInputStream;

import com.lowaltitude.inspection.bootstrap.infrastructure.storage.PlatformStorage;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/** 每版独立私有键。只接受能完整解码且格式相符的签收图，不接受外部地址。 */
@Component
final class RentalProofStore implements RentalPorts.Proofs {
    private static final int LIMIT = 2 * 1024 * 1024;
    private static final String JPEG = "data:image/jpeg;base64,";
    private static final String PNG = "data:image/png;base64,";
    private final PlatformStorage.Area area;
    private final Path local;

    RentalProofStore(PlatformStorage storage, @Value("${rental.proof-dir:}") String directory) {
        area = storage.isS3() ? storage.privateArea("rental") : null;
        local = directory.isBlank() ? null : Path.of(directory);
    }

    public void save(UUID revision, String image) {
        byte[] bytes = validate(image);
        String key = revision.toString();
        if (area != null) {
            area.put(key, bytes, image.startsWith(PNG) ? "image/png" : "image/jpeg");
        } else {
            if (local == null) throw new IllegalStateException("rental proof storage is unavailable");
            try {
                Files.createDirectories(local);
                Files.write(local.resolve(key), bytes, java.nio.file.StandardOpenOption.CREATE_NEW);
            } catch (IOException failure) {
                throw new IllegalStateException("rental proof storage failed", failure);
            }
        }
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCompletion(int status) {
                    if (status != STATUS_ROLLED_BACK) return;
                    if (area != null) area.delete(key);
                    else try {
                        Files.deleteIfExists(local.resolve(key));
                    } catch (IOException failure) {
                        throw new IllegalStateException("rental proof cleanup failed", failure);
                    }
                }
            });
        }
    }

    public String read(UUID revision) {
        String key = revision.toString();
        try {
            byte[] bytes = area != null ? area.get(key).orElse(null)
                    : local == null ? null : Files.readAllBytes(local.resolve(key));
            if (bytes == null || bytes.length == 0) throw new RentalException(RentalException.Error.NOT_FOUND);
            return (bytes[0] == (byte) 0x89 ? PNG : JPEG) + Base64.getEncoder().encodeToString(bytes);
        } catch (IOException failure) {
            throw new RentalException(RentalException.Error.NOT_FOUND);
        }
    }

    private static byte[] validate(String image) {
        String prefix = image.startsWith(PNG) ? PNG : JPEG;
        if (!image.startsWith(prefix) || image.length() > LIMIT * 4 / 3 + 32) {
            throw new IllegalArgumentException("invalid proof");
        }
        byte[] bytes = Base64.getDecoder().decode(image.substring(prefix.length()));
        if (bytes.length > LIMIT || bytes.length < 12) throw new IllegalArgumentException("invalid image size");
        try (var input = new MemoryCacheImageInputStream(new ByteArrayInputStream(bytes))) {
            var readers = ImageIO.getImageReaders(input);
            if (!readers.hasNext()) throw new IllegalArgumentException("invalid image data");
            var reader = readers.next();
            try {
                reader.setInput(input, true, true);
                if (!reader.getFormatName().equalsIgnoreCase(prefix.equals(PNG) ? "png" : "jpeg")
                        || (long) reader.getWidth(0) * reader.getHeight(0) > 12_000_000L || reader.read(0) == null) {
                    throw new IllegalArgumentException("invalid image data");
                }
            } finally {
                reader.dispose();
            }
            return bytes;
        } catch (IOException failure) {
            throw new IllegalArgumentException("invalid proof image");
        }
    }
}
