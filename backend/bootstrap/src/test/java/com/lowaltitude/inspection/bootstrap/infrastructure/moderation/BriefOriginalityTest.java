package com.lowaltitude.inspection.bootstrap.infrastructure.moderation;

import com.lowaltitude.inspection.content.application.selection.BriefOriginality;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.lowaltitude.inspection.content.application.NewsIntelligence.Draft;
import org.junit.jupiter.api.Test;

class BriefOriginalityTest {
    private static final String TITLE = "云台模块的兼容条件";
    private static final String INTRO = "这次更新涉及不同接口的协同。设备侧对时间戳的处理和地面端的文件索引分别由两个模块完成，具体启用范围以硬件版本为准。";
    private static final String END = "实际使用时应区分传感器输入和预览端输出，兼容列表中只有列明的软件版本能够同时读取上述数据。";
    private static final String PROSE = "为了便于使用者在多个界面之间快速查找素材，文件管理模块会依次显示照片的拍摄日期、"
            + "存储路径、当前分组和文件大小，用户也可从同一位置查看缩略图并打开之前记录的短片。";
    private static final String SPECS = "AX-20三轴机械云台、1/1.3英寸CMOS影像传感器、4K@60fps视频录制、H.265视频编码、实时动态差分定位系统、激光雷达、图传时延≤20毫秒";
    private static final String TERMS = "视觉惯性里程计、全向双目视觉系统、实时动态差分定位、激光雷达、三轴机械云台、光学防抖、电子防抖、自动对焦、图像传感器、超广角镜头";

    @Test
    void allowsASpecificationListInsideAnIndependentlyWrittenBrief() {
        String source = "资料页的主要配置如下。" + SPECS + "。完整兼容表另附。";
        assertTrue(BriefOriginality.acceptable(source, new Draft(TITLE, INTRO + SPECS + "。" + END)));
        assertTrue(BriefOriginality.acceptable(TERMS, new Draft(TITLE, INTRO + TERMS + "。" + END)));
    }

    @Test
    void separateFactStatementsCanProceedToReviewOnlyForResearchNotes() {
        String camera = "画面预览和原片保存使用不同的分辨率与色彩模式";
        String timeline = "时间轴起点以设备端首次记录传感器数据的时刻为准";
        String output = "导出的文件附带设备编号、镜头设置以及采集时间";
        String notes = "处理流程说明。" + timeline + "。存储功能说明。" + output + "。相机设置说明。" + camera + "。";
        Draft brief = new Draft(TITLE, "这次软件调整涉及三个环节。" + camera + "，两项设置可以分别查看。"
                + output + "，可据此区分批次。核对设备时钟时还需留意，" + timeline + "，与预览打开的时间无关。");
        assertFalse(BriefOriginality.acceptable(notes, brief));
        assertFalse(BriefOriginality.acceptable(notes, brief, false));
        assertTrue(BriefOriginality.acceptable(notes, brief, true));
    }

    @Test
    void ordinaryCopiedParagraphsAndFragmentsRemainBlockedInResearchNotes() {
        String notes = INTRO + "\n" + PROSE + "\n" + END;
        String pasted = PROSE.substring(40, 73) + "此外，" + PROSE.substring(0, 30);
        String edited = PROSE.substring(0, 38) + "还" + PROSE.substring(39);
        String rephrased = PROSE.replace("，", "；").replace("、", "\u200B ").replace("。", "！");
        for (String text : new String[]{PROSE, pasted, edited, rephrased}) {
            Draft draft = new Draft(TITLE, "这次更新面向不同的设备。" + text + "说明文档另附界面截图，便于操作人员查阅。");
            assertFalse(BriefOriginality.acceptable(notes, draft, true));
        }
        Draft copy = new Draft(TITLE, (INTRO + END).replace("，", "、").replace("。", "！"));
        assertFalse(BriefOriginality.acceptable(INTRO + END, copy, false));
        assertFalse(BriefOriginality.acceptable(INTRO + END, copy, true));
    }

    @Test
    void aCompleteSourceParagraphCannotBeDisguisedWithNewSurroundingText() {
        String notes = PROSE + "\n" + END + "\n" + TERMS;
        String inserted = END.replace("，", "：");
        Draft draft = new Draft(TITLE, INTRO + inserted + "说明文档另附对应界面截图，便于设备操作人员查阅。");
        assertFalse(BriefOriginality.acceptable(notes, draft, true));
    }

    @Test
    void copiedTechnicalListsAndInternalRepetitionCannotServeAsAWholeNewBrief() {
        Draft collage = new Draft(TITLE, TERMS + "。详细参数包括以下项目。" + SPECS);
        assertFalse(BriefOriginality.acceptable(SPECS + "。技术项目如下。" + TERMS, collage, true));
        Draft repeated = new Draft(TITLE, INTRO + END + INTRO.replace("。", "；"));
        assertFalse(BriefOriginality.acceptable(SPECS + TERMS, repeated, true));
        assertTrue(BriefOriginality.acceptable(SPECS, new Draft(TITLE, INTRO + SPECS + END), true));
    }

    @Test
    void keepsBothLimitsForOrdinaryProse() {
        String exact = PROSE.substring(0, 60);
        assertTrue(BriefOriginality.acceptable(PROSE, new Draft(TITLE, INTRO + exact + END + "具体适配项目可在各设备的明细中查看。")));
        assertFalse(BriefOriginality.acceptable(PROSE, new Draft(TITLE, INTRO + exact + PROSE.charAt(60)
                + END + "具体适配项目可在各设备的明细中查看。")));
        assertFalse(BriefOriginality.acceptable(PROSE,
                new Draft(TITLE, INTRO + PROSE.substring(0, 50) + END.substring(0, 15))));
    }

    @Test
    void noWindowCrossesFromTitleIntoBodyButBothContributeToTheBudget() {
        String source = PROSE + "第二节介绍设备接口。" + END;
        String body = PROSE.substring(15, 30) + INTRO + END + "表格中的内容为软件与硬件适配关系。";
        assertTrue(BriefOriginality.acceptable(source, new Draft(PROSE.substring(0, 15), body)));
        assertFalse(BriefOriginality.acceptable(source, new Draft(PROSE.substring(0, 20), body)));
    }

    @Test
    void doesNotExcuseAParagraphWithAnOccasionalModelNumberOrTechnicalNoun() {
        String source = PROSE.substring(0, 31) + "AX-20和激光雷达" + PROSE.substring(32, 56);
        assertFalse(BriefOriginality.acceptable(source, new Draft(TITLE, INTRO + source + END)));
    }

    @Test
    void rejectsLightEditsSpacingAndStitchedExcerpts() {
        String edited = PROSE.substring(0, 40) + "另" + PROSE.substring(41);
        String spaced = String.join(" \u200b", PROSE.split(""));
        String stitched = PROSE.substring(40, 73) + "此外，" + PROSE.substring(0, 30);
        for (String passage : new String[]{edited, spaced, stitched}) {
            assertFalse(BriefOriginality.acceptable(PROSE, new Draft(TITLE, INTRO + passage + END)));
        }
    }

    @Test
    void repeatingTheSameTechnicalTermsDoesNotCreateMoreCredit() {
        String copied = "第一组配置激光雷达和毫米波雷达，第二组组合使用激光雷达与毫米波雷达，"
                + "第三组单独测试激光雷达，再把毫米波雷达和激光雷达的记录与另一组毫米波雷达、激光雷达比对。";
        assertFalse(BriefOriginality.acceptable(copied, new Draft(TITLE, INTRO + copied + END)));
    }

    @Test
    void denseTechnicalLanguageCannotExemptACopiedBodyOrSeveralLongExtracts() {
        assertFalse(BriefOriginality.acceptable(SPECS, new Draft(TITLE, SPECS + END)));
        assertFalse(BriefOriginality.acceptable(SPECS + TERMS, new Draft(TITLE, INTRO + SPECS + TERMS + END)));
        assertFalse(BriefOriginality.acceptable(SPECS + TERMS, new Draft(TITLE, TERMS + INTRO + SPECS + END)));
    }
}
