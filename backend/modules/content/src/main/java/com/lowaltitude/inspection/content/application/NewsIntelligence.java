package com.lowaltitude.inspection.content.application;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;

/** 检索和撰稿不授予发布权限。终稿图文一次审核，业务授权和发布资格由选稿服务复验。 */
public interface NewsIntelligence {
    String REVIEW_MODEL = "qwen3.5-plus";
    record Hit(String title, String url) {}
    record FinalReview(Draft draft, String evidence, String category, Hit primary, Hit secondary,
                       String originalAuthor, String imageCredit, String coverUrl, boolean reprintAuthorized,
                       OffsetDateTime publishedAt) {}
    Check reviewFinal(FinalReview review);
    record Draft(String title, String body) {}
    /** 仅可纠正的编辑问题有返工原因。安全拒绝、服务异常及不完整的判断不能触发返工。 */
    enum Revision { LENGTH, REPETITION, PARAMETERS, MODEL, DATES, SCOPE, EVIDENCE, ORIGINALITY }
    record Check(boolean passed, String traceId, Revision issue) {
        public Check(boolean passed, String traceId) {
            this(passed, traceId, null);
        }
    }

    final class DraftFormatException extends IllegalStateException {
        private final Revision issue;
        public DraftFormatException(Revision issue) {
            super("Invalid brief format");
            this.issue = issue;
        }
        public Revision issue() { return issue; }
    }

    /** secondary 为空仅限经核实的权威原发。needsRecheck 用于标记旧版需要二次复查的材料，不能直接送新流程发布。 */
    record Research(String title, String category, OffsetDateTime publishedAt, String facts,
                    Hit primary, Hit secondary, String traceId, boolean needsRecheck) {
        public Research(String title, String category, OffsetDateTime publishedAt, String facts,
                        Hit primary, Hit secondary, String traceId) {
            this(title, category, publishedAt, facts, primary, secondary, traceId, true);
        }
    }

    boolean ready();
    Optional<Research> research(String query);
    Check verifyResearch(Research research, Draft draft);
    List<Hit> search(String query, List<String> sites);
    Draft compose(String evidence);
    Draft revise(String evidence, Draft previous, Revision issue);
    Check verify(String evidence, Draft draft);
    /** 对全网检索整理的事实笔记做独立核验。授权供稿仍用原文比对。 */
    Check verifyWebBrief(String facts, Draft draft);
    Check moderate(Draft draft, String coverUrl);

    /** 审查已核权的转载原稿，只返回判定与回执，不生成正文或授予转载权限。 */
    Check verifyReprint(String title, String body, String category);

    /** 正文连同原作者与摄影署名不超过 6200 字，文字审核回执按分片顺序用 / 连接。 */
    Check moderateText(String title, String body);
    Check moderateImage(String coverUrl);
}
