package com.lowaltitude.inspection.content.application;

import com.lowaltitude.inspection.content.application.NewsIntelligence.Check;
import com.lowaltitude.inspection.content.application.NewsIntelligence.Draft;
import com.lowaltitude.inspection.content.application.NewsIntelligence.DraftFormatException;
import com.lowaltitude.inspection.content.application.NewsIntelligence.Revision;

/** 仅用于生成的简讯。试跑和正式选稿均从原材料出发，至多改写一次，终稿另行核验。 */
public final class NewsBriefReview {
    private NewsBriefReview() {}

    public record Result(Draft draft, Check verification, Revision firstIssue, boolean revised) {}

    public static Result prepare(NewsIntelligence ai, String evidence, String researchId) {
        var first = attempt(ai, evidence, researchId, null);
        if (first.verification().passed() || first.firstIssue() == null) return first;
        return attempt(ai, evidence, researchId, first);
    }

    private static Result attempt(NewsIntelligence ai, String evidence, String researchId, Result first) {
        Draft draft;
        try {
            draft = first == null ? ai.compose(evidence) : ai.revise(evidence, first.draft(), first.firstIssue());
        } catch (DraftFormatException format) {
            return result(null, new Check(false, null, format.issue()), first);
        }
        if (draft == null || draft.title() == null || draft.body() == null
                || !NewsSelectionPolicy.allowed(draft.title() + "\n" + draft.body())
                || first != null && draft.equals(first.draft())) {
            return result(draft, new Check(false, null), first);
        }
        if (!NewsSelectionPolicy.consistent(evidence, draft)) {
            return result(draft, new Check(false, null, Revision.PARAMETERS), first);
        }
        var check = researchId == null ? ai.verify(evidence, draft) : ai.verifyWebBrief(evidence, draft);
        // 校验回执必须属于这一次核对。不能重用初检或首稿的回执。
        if (!validCheck(check, researchId, first)) {
            return result(draft, new Check(false, null), first);
        }
        return result(draft, check, first);
    }

    private static boolean validCheck(Check check, String researchId, Result first) {
        if (check == null || check.passed() && check.issue() != null) return false;
        String id = check.traceId();
        if (id == null) return !check.passed();
        return !id.isBlank() && id.length() <= 180 && !id.equals(researchId)
                && (first == null || !id.equals(first.verification().traceId()));
    }

    private static Result result(Draft draft, Check check, Result first) {
        return new Result(draft, check, first == null ? check.issue() : first.firstIssue(), first != null);
    }
}
