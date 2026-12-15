package com.lowaltitude.inspection.content.application;

import com.lowaltitude.inspection.ops.common.OpsException;
import com.lowaltitude.inspection.ops.media.OpsMediaService;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.stereotype.Component;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.multipart.MultipartHttpServletRequest;
import org.springframework.web.multipart.support.StandardServletMultipartResolver;
import org.springframework.web.servlet.DispatcherServlet;

/** Servlet 的 multipart 配额是全局的。只对投稿放宽，避免其他接口把 300 MiB 读成字节数组。 */
@Component(DispatcherServlet.MULTIPART_RESOLVER_BEAN_NAME)
final class MediaMultipartResolver extends StandardServletMultipartResolver {
    private static final long ORIGINAL_FILE = 50L * 1024 * 1024;
    private static final long ORIGINAL_REQUEST = 51L * 1024 * 1024;

    @Override
    public MultipartHttpServletRequest resolveMultipart(HttpServletRequest request) {
        if ("POST".equals(request.getMethod()) && request.getRequestURI().equals(
                request.getContextPath() + ContentVideoSubmissionController.UPLOAD)) {
            try {
                return super.resolveMultipart(request);
            } catch (MaxUploadSizeExceededException tooLarge) {
                throw new OpsException(OpsMediaService.SubmissionError.TOO_LARGE);
            }
        }
        long length = request.getContentLengthLong();
        if (length > ORIGINAL_REQUEST) throw new MaxUploadSizeExceededException(ORIGINAL_REQUEST);
        var parsed = super.resolveMultipart(request);
        if (length < 0 || length > ORIGINAL_FILE) {
            long total = 0;
            for (var files : parsed.getMultiFileMap().values()) {
                for (var file : files) {
                    total += file.getSize();
                    if (file.getSize() > ORIGINAL_FILE || total > ORIGINAL_REQUEST) {
                        cleanupMultipart(parsed);
                        throw new MaxUploadSizeExceededException(ORIGINAL_FILE);
                    }
                }
            }
        }
        return parsed;
    }
}
