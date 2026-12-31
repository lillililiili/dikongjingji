package com.lowaltitude.inspection.content.application.selection;

import com.lowaltitude.inspection.content.application.NewsIntelligence;
import com.lowaltitude.inspection.content.application.NewsIntelligence.Draft;
import com.lowaltitude.inspection.content.application.NewsIntelligence.DraftFormatException;
import com.lowaltitude.inspection.content.application.NewsIntelligence.Revision;
import com.lowaltitude.inspection.content.application.NewsSelectionPolicy;

/** 终审前只修正一次可识别的本地格式或事实问题。服务异常和内容风险不能触发改写。 */
public final class NewsBriefPreparation {
    private NewsBriefPreparation() {}

    public static Draft compose(NewsIntelligence ai,String evidence,boolean web) {
        if (evidence == null || evidence.isBlank() || !NewsSelectionPolicy.allowed(evidence)) return null;
        Draft first;
        Revision reason;
        try {
            first = ai.compose(evidence);
            if (first==null || first.title()==null || first.body()==null
                    || !NewsSelectionPolicy.allowed(first.title()+"\n"+first.body())) return null;
            if (NewsSelectionPolicy.supportedFacts(evidence,first)) {
                if (BriefOriginality.acceptable(evidence,first,web)) return first;
                reason = Revision.ORIGINALITY;
            } else {
                reason = NewsSelectionPolicy.consistent(evidence,first) ? Revision.EVIDENCE : Revision.PARAMETERS;
            }
        } catch (DraftFormatException malformed) {
            if (malformed.issue() == null) return null;
            first = null;
            reason = malformed.issue();
        }
        try {
            Draft corrected = ai.revise(evidence,first,reason);
            return NewsSelectionPolicy.supportedFacts(evidence,corrected)
                    && BriefOriginality.acceptable(evidence,corrected,web) ? corrected : null;
        } catch (DraftFormatException invalid) {
            return null;
        }
    }
}
