package com.lowaltitude.inspection.content.application;

import static org.assertj.core.api.Assertions.assertThat;

import com.lowaltitude.inspection.ops.OpsContractChecker;
import org.junit.jupiter.api.Test;

/** 契约 contracts/openapi-ops-video-review.yaml 和 OpsVideoReviewController 逐项对照（用户投稿的视频先审后发）。 */
class OpsVideoReviewOpenApiContractTest {

    private final OpsContractChecker checker = new OpsContractChecker("openapi-ops-video-review.yaml",
            OpsVideoReviewController.class)
            .response("OpsVideoSubmission", OpsVideoSubmissionView.class)
            .response("OpsVideoSubmissionPage", OpsVideoSubmissionPageView.class)
            .request("OpsVideoRejectRequest", OpsVideoReviewController.RejectRequest.class, "reason")
            .enumeration("OpsVideoSubmissionStatus", ContentVideoSubmissionStatus.class)
            .enumeration("OpsVideoOrientation", ContentVideoOrientation.class)
            .other("ApiError", "OpsVideoReviewErrorCode");

    @Test
    void contractMatchesTheController() {
        checker.verifyAll("1.1.0");
        checker.verifyOpsErrors("OpsVideoReviewErrorCode", ContentVideoReviewError.values());
    }

    @Test
    void limitsAreTheOnesTheServiceEnforces() {
        assertThat(OpsContractChecker.map(OpsContractChecker.map(OpsContractChecker.map(checker.schemas()
                .get("OpsVideoRejectRequest")).get("properties")).get("reason")).get("maxLength"))
                .isEqualTo(ContentVideoSubmissionService.MAX_REASON);
        assertThat(checker.text()).contains("maximum: " + ContentVideoSubmissionService.MAX_PAGE_SIZE);
    }
}
