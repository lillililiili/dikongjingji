package com.lowaltitude.inspection.content.application;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockPart;
import org.springframework.web.multipart.MaxUploadSizeExceededException;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class MediaMultipartResolverTest {
    private static final long MIB = 1024L * 1024;
    private final MediaMultipartResolver resolver = new MediaMultipartResolver();

    @Test
    void onlyTheSubmissionRouteAcceptsLargeFiles() {
        var request = upload(ContentVideoSubmissionController.UPLOAD, 300 * MIB, 300 * MIB + 512);
        assertThat(resolver.resolveMultipart(request).getFile("file").getSize()).isEqualTo(300 * MIB);
        for (String path : new String[]{"/api/v1/ops/media", ContentVideoSubmissionController.UPLOAD + "/extra"}) {
            assertThatThrownBy(() -> resolver.resolveMultipart(upload(path, 100 * MIB, 100 * MIB + 512)))
                    .isInstanceOf(MaxUploadSizeExceededException.class);
        }
    }

    @Test
    void otherRoutesKeepTheirPerFileLimitWithOrWithoutContentLength() {
        String path = "/api/v1/ops/media";
        assertThat(resolver.resolveMultipart(upload(path, 50 * MIB, 50 * MIB + 512)).getFile("file"))
                .isNotNull();
        for (long length : new long[]{-1, 50 * MIB + 513}) {
            assertThatThrownBy(() -> resolver.resolveMultipart(upload(path, 50 * MIB + 1, length)))
                    .isInstanceOf(MaxUploadSizeExceededException.class);
        }
    }

    private static MockHttpServletRequest upload(String path, long fileBytes, long totalBytes) {
        var request = new MockHttpServletRequest("POST", path) {
            @Override public long getContentLengthLong() { return totalBytes; }
        };
        request.setContentType("multipart/form-data; boundary=test");
        request.addPart(new MockPart("file", "clip.mp4", new byte[1]) {
            @Override public long getSize() { return fileBytes; }
        });
        return request;
    }
}
