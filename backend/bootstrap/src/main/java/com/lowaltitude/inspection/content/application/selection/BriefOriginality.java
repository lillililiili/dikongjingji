package com.lowaltitude.inspection.content.application.selection;

import java.text.Normalizer;
import java.util.BitSet;
import java.util.HashSet;
import java.util.Locale;
import java.util.regex.Pattern;

import com.lowaltitude.inspection.content.application.NewsIntelligence.Draft;

/** 简讯局部摘录检查。参数是否真实、单位是否等价仍由事实核验负责。 */
public final class BriefOriginality {
    private static final int WINDOW = 20;
    private static final int LIMIT = 60;
    private static final int ANCHOR = 12;
    private static final int BRIDGE = 5;
    private static final int REPEAT = 28;
    private static final Pattern PUNCTUATION = Pattern.compile("[\\p{P}\\p{S}]");
    private static final int MAX_CREDIT = 30;
    private static final Pattern SPACE = Pattern.compile("[\\p{Z}\\s\\p{Cf}]");
    private static final Pattern FIXED = Pattern.compile(
            "视觉惯性里程计|全向双目视觉系统|实时动态差分定位(?:系统)?|全球导航卫星系统|惯性测量单元|"
            + "激光雷达|毫米波雷达|三轴机械云台|云台控制指令|图传时延|图像传感器|影像传感器|超广角镜头|"
            + "光学防抖|电子防抖|自动对焦|视频编码|最大起飞重量|最大飞行时间|额定载荷|"
            + "(?<![a-z0-9])(?:gnss|rtk|lidar|cmos|imu|slam|h\\.26[45]|"
            + "[a-z]{1,10}-?\\d{1,5}(?:[.-]\\d{1,4}){0,3}[a-z]{0,3}|"
            + "(?:[248]k|720p|1080p|2160p)(?:@\\d{1,3}(?:\\.\\d+)?fps)?)(?![a-z0-9])|"
            + "[<>≤≥±]?\\d+(?:\\.\\d+)?(?:[/×x]\\d+(?:\\.\\d+)?)?"
            + "(?:万像素|像素|英寸|毫米|厘米|千米|公里|米/秒|千克|公斤|毫秒|分钟|小时|帧/秒|米|克|秒|"
            + "(?:fps|ghz|mhz|khz|hz|mah|mm|cm|km/h|km|m/s|ms|kg|mp|mbps|gb|tb|m|g|w)(?![a-z])|%|°c|°)",
            Pattern.CASE_INSENSITIVE);

    private BriefOriginality() {}

    public static boolean acceptable(String evidence, Draft draft) {
        return acceptable(evidence, draft, false);
    }

    /** 由检索流程标明事实材料。不得根据文本内容猜测来源，未知来源按原文处理。 */
    public static boolean acceptable(String evidence, Draft draft, boolean researchFacts) {
        if (evidence == null || draft == null || draft.title() == null || draft.body() == null) return false;
        String source = normalize(evidence);
        String title = normalize(draft.title());
        String body = normalize(draft.body());
        if (source.isEmpty() || title.isEmpty() || body.isEmpty() || copiedOrRepeated(evidence, body)) return false;
        // 模型整理的事实要点允许分散复用，最终仍由独立核对员逐句核验事实与原创性。
        if (researchFacts) return true;

        // 标题、正文各自匹配，避免跨边界拼成一个窗口。重复命中同一位置只计一次。
        int length = title.length() + body.length();
        int overlap = 0;
        int credit = 0;
        for (String text : new String[]{title, body}) {
            BitSet matches = matched(source, text, WINDOW);
            overlap += matches.cardinality();
            for (int start = matches.nextSetBit(0); start >= 0; ) {
                int end = matches.nextClearBit(start);
                credit += technicalCredit(text, start, end);
                start = matches.nextSetBit(end);
            }
        }
        // 即使是参数清单，也不允许超过半篇或通过多段拼接无限累加抵扣。
        int counted = overlap - Math.min(credit, MAX_CREDIT);
        return overlap * 2 <= length && counted <= LIMIT && counted * 3 <= length;
    }

    private static BitSet matched(String source, String text, int window) {
        BitSet positions = new BitSet(text.length());
        for (int i = 0; i + window <= text.length(); i++) {
            if (source.contains(text.substring(i, i + window))) positions.set(i, i + window);
        }
        return positions;
    }

    private static boolean copiedOrRepeated(String evidence, String body) {
        // 去掉分隔符后复查整段照搬、只改标点及明显重复；不把分散事实都当作同一段。
        String text = fingerprint(body);
        if (text.isEmpty()) return true;
        for (int i = 0; i + 2 * REPEAT <= text.length(); i++) {
            if (text.indexOf(text.substring(i, i + REPEAT), i + REPEAT) >= 0) return true;
        }
        // 独立成段的叙述不能靠在前后添加新句绕过。固定规格表仍受下方整稿占比和连续段限制。
        for (String paragraph : evidence.split("\\R")) {
            String line = normalize(paragraph);
            String key = fingerprint(line);
            if (key.length() >= 40 && text.contains(key) && technicalCredit(line, 0, line.length()) == 0) return true;
        }
        BitSet matches = matched(fingerprint(normalize(evidence)), text, ANCHOR);
        if (matches.cardinality() * 4 >= text.length() * 3) return true;

        // 短连接词和零星改字不打断拼贴段。长规格串仍只抵扣一次固定术语。
        for (int start = matches.nextSetBit(0); start >= 0; ) {
            int end = matches.nextClearBit(start);
            int next = matches.nextSetBit(end);
            while (next >= 0 && next - end <= BRIDGE) {
                end = matches.nextClearBit(next);
                next = matches.nextSetBit(end);
            }
            if (end - start > LIMIT
                    && end - start - Math.min(technicalCredit(text, start, end), MAX_CREDIT) > LIMIT) return true;
            start = next;
        }
        return false;
    }

    private static String fingerprint(String normalized) {
        return PUNCTUATION.matcher(normalized).replaceAll("").toLowerCase(Locale.ROOT);
    }

    private static int technicalCredit(String text, int start, int end) {
        var tokens = FIXED.matcher(text).region(start, end).useTransparentBounds(true);
        var distinct = new HashSet<String>();
        int technical = 0;
        while (tokens.find()) {
            // 同一段反复出现的术语只计一次，防止堆叠技术名词掩盖叙述照搬。
            if (distinct.add(tokens.group().toLowerCase(Locale.ROOT))) technical += tokens.end() - tokens.start();
        }
        // 一个连续命中段内至少两种固定表达、合计至少占一半时，仅这些固定表达按半数抵扣。
        return distinct.size() >= 2 && technical * 2 >= end - start ? technical / 2 : 0;
    }

    private static String normalize(String text) {
        return SPACE.matcher(Normalizer.normalize(text, Normalizer.Form.NFKC)).replaceAll("");
    }
}
