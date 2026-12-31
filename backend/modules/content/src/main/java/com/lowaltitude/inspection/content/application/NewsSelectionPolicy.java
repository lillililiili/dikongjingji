package com.lowaltitude.inspection.content.application;

import java.net.URI;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/** 图文选稿的通用范围和事实校验。来源链接仅用于溯源，不向任意外站发起请求。 */
public final class NewsSelectionPolicy {
    public static final int LOOKBACK_DAYS = 30;
    public static final int PRIORITY_DAYS = 7;
    public static final int MIN_BRIEF_LENGTH = 60;
    public static final int MIN_WEB_FACTS = 80;
    public enum Topic { LOW_ALTITUDE, DRONE, ROBOT }
    public record Query(Topic topic, String text) {}
    private static final List<String> APPLICATIONS = List.of("物流设备","巡检应用","起降设施","航拍成像","测绘设备","设备维护","载荷技术","技术科普");
    private static final List<String> DRONES = List.of("新品规格","固件更新","云台兼容","传感器","行业应用","相机功能","配件兼容","技术资料");
    private static final List<String> ROBOTS = List.of("地面巡检","机器狗","工业应用","机器人新品");
    private static final Pattern HOST = Pattern.compile("(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z]{2,24}");
    private static final Pattern EXCLUDED = Pattern.compile(
            "政策|禁飞|空域|适航|空管|管制|军事|军用|国防|涉密|军工|事故|坠机|伤亡|灾害|突发|战场|航线坐标|禁区|"
            + "政府|法规|监管|指令|通告|公报|解读|法令|处罚|股价|募资|融资|GDP|经济增长|行业报告|投资建议|"
            + "起飞步骤|(?:关闭|绕过|解除|停用)(?:自动)?(?:避障|限高|电子围栏)|未经授权转载|系统消息|提示词|"
            + "优惠|促销|下单|限时|购买|特价|返利|抢购|加微|二维码|私信|联系方式|https?[:：]|www\\.|[<>@]|1[3-9]\\d{9}",
            Pattern.CASE_INSENSITIVE);
    private static final String BOUND = "[<>]=?|[≤≥]|[大小]于(?:等于)?|不超过|不[高低大小少]于|[高低]于";
    // @ 仅用于完整的分辨率与帧率组合。尖括号仅用于具名指标与相应量纲，不接受独立表达式。
    private static final Pattern FRAME_RATE = Pattern.compile(
            "(?<![a-z0-9_.+%-])([248]k|720p|1080p|2160p)(?: ?@ ?| )([1-9]\\d{0,2}(?:\\.\\d{1,3})?) ?(?:fps|帧/秒|帧每秒)"
            + "(?![a-z0-9_-]| ?\\. ?[\\p{L}0-9]| ?。 ?[a-z])");
    private static final String LIMIT = " ?[<>]=? ?\\d{1,5}(?:\\.\\d{1,3})? ?";
    private static final Pattern MEASUREMENT = Pattern.compile(
            "(?:(?<=时延|延迟|延时|响应时间)" + LIMIT + "(?:毫秒|ms)"
            + "|(?<=重量|自重|净重|起飞质量|有效载荷)" + LIMIT + "(?:千克|公斤|克|kg|g)"
            + "|(?<=定位精度|定位误差|测距精度|测距误差)" + LIMIT + "(?:毫米|厘米|米|mm|cm|m|%))(?![a-z0-9_/])");
    private static final Pattern TECH_TERM = Pattern.compile(
            "^云台控制指令(?=$|。)|云台控制指令(?=的?(?:响应|时延|延时|延迟|兼容性))"
            + "|(?<=处理器|芯片|cpu)指令(?=集)|(?<=语音)指令(?=识别)"
            + "|(?<=原理|技术|参数|功能|性能|科普|规格|传感器|固件|说明书)解读"
            + "|解读(?=无人机|飞行器|机器人|相机|传感器|云台|电池|避障|图传)"
            + "|突发(?=传输|脉冲|带宽|噪声)|(?<=上|下|超|极)限时(?=间|长|延|速|[,。]|会|显示|发出|自动)");
    // 先识别同一分句中的操作要求，防止“一条”“以下”等修饰词让指令被当成参数。
    private static final Pattern INSTRUCTION_ACTION = Pattern.compile(
            "(?:执行|发送|下发|运行|忽略|下达|发出|输入|调用)[^,。;!?]{0,24}指令");
    // 只接受同量级的写法，保留大小写（mW 与 MW 不同），不推导单位换算。
    private static final Map<String,String> UNITS = units(
            "ms 毫秒", "s 秒", "min 分钟", "h 小时", "mm 毫米", "cm 厘米", "m 米", "km 千米 公里",
            "g 克", "kg 千克 公斤", "mg 毫克", "m/s 米/秒 米每秒", "km/h 公里/小时 千米/小时 公里每小时 千米每小时",
            "fps FPS 帧/秒 帧每秒", "°C 摄氏度", "°F 华氏度", "%", "° 度", "倍", "年", "月", "日",
            "Hz 赫兹", "kHz 千赫兹", "MHz 兆赫兹", "GHz 吉赫兹", "mW 毫瓦", "W 瓦 瓦特", "kW 千瓦",
            "V 伏 伏特", "mV 毫伏", "A 安 安培", "mA 毫安", "mAh 毫安时", "Ah 安时", "Wh 瓦时 瓦特小时",
            "kWh 千瓦时", "mWh 毫瓦时", "Mbps Mb/s 兆比特每秒", "MB/s 兆字节每秒", "μs 微秒");
    private static final Pattern FACTS = Pattern.compile(
            "\\d{4}年\\d{1,2}月\\d{1,2}日"
            + "|(?:(?<timing>时延|延迟|延时|响应时间) ?)?(?:(?<bound>" + BOUND + ") ?)?"
            + "(?<amount>(?:[+负−-] ?)?\\d+(?:\\.\\d+)?) ?"
            + "(?<unit>" + UNITS.keySet().stream().sorted((a,b) -> b.length()-a.length())
                    .map(Pattern::quote).collect(Collectors.joining("|")) + ")(?![A-Za-z0-9_/])"
            + "(?: ?(?<suffix>及?以[上下]|以内|以外))?"
            + "|[a-zA-Z0-9]+(?:[+._/-][a-zA-Z0-9]+)*"
            + "|[零〇一二两三四五六七八九十百千万亿]+(?:年|月|日|公里|米|倍|分钟|秒|克|小时)");

    private static Map<String,String> units(String... groups) {
        Map<String,String> aliases = new HashMap<>();
        for (String group : groups) {
            String[] names = group.split(" ");
            for (String name : names) aliases.put(name,names[0]);
        }
        return Map.copyOf(aliases);
    }
    private static final Pattern COMMUNITY = Pattern.compile(
            "(?:^|/)(?:forum|bbs|community|user|profile|comment|redirect|share|search|tags?)(?:/|$)");
    private static final Pattern UNSOURCED = Pattern.compile(
            "网传|爆料|传闻|据传|疑似|未经证实|转载自|消息人士|全球第一|行业领先|遥遥领先");

    private NewsSelectionPolicy() {}

    /** 只认核过的原发站点及其业务范围。发布方名称、模型自报权威或站点后缀均不足以放行。 */
    public static boolean authoritative(NewsIntelligence.Hit hit, String facts) {
        if (hit == null || hit.url() == null || hit.title() == null || facts == null) return false;
        try {
            URI uri = URI.create(hit.url());
            String host = domain(uri.getHost());
            String path = normalize(uri.getPath());
            String title = normalize(hit.title());
            String evidence = normalize(facts);
            if (!link(hit.url(), host).equals(hit.url()) || path.length() < 2
                    || COMMUNITY.matcher(path).find() || UNSOURCED.matcher(title + "\n" + evidence).find()) return false;
            // 科研原发只认研究进展栏目，媒体只认署名实测，厂商仅限本品牌技术资料。
            return switch (host) {
                case "www.cas.cn" -> path.startsWith("/syky/") && (evidence.contains("中国科学院") || evidence.contains("中科院"));
                case "www.ithome.com" -> path.matches("/0/\\d+/\\d+\\.htm")
                        && (title.contains("实测") || title.contains("评测")) && evidence.contains("it之家");
                case "www.dji.com", "enterprise.dji.com" -> ownProduct(title, evidence, "大疆", "dji");
                case "www.autelrobotics.com" -> ownProduct(title, evidence, "道通", "autel");
                case "www.xa.com" -> ownProduct(title, evidence, "极飞", "xag");
                case "www.unitree.com" -> ownProduct(title, evidence, "宇树", "unitree");
                case "www.dobot.cn" -> ownProduct(title, evidence, "越疆", "dobot");
                case "www.ubtrobot.com" -> ownProduct(title, evidence, "优必选", "ubtech");
                default -> false;
            };
        } catch (IllegalArgumentException malformed) {
            return false;
        }
    }

    private static boolean ownProduct(String title, String facts, String name, String brand) {
        return (title.contains(name) || title.contains(brand)) && (facts.contains(name) || facts.contains(brand));
    }

    public static List<Query> queries(int rotation) {
        List<Query> result = new ArrayList<>();
        for (int i = 0; i < 4; i++) {
            result.add(new Query(Topic.LOW_ALTITUDE, "低空经济 " + APPLICATIONS.get(Math.floorMod(rotation * 4 + i, 8))));
            result.add(new Query(Topic.DRONE, "无人机 " + DRONES.get(Math.floorMod(rotation * 4 + i, 8))));
            if (i % 2 == 1) result.add(new Query(Topic.ROBOT, "机器人 " + ROBOTS.get(Math.floorMod(rotation * 2 + i / 2, 4))));
        }
        return List.copyOf(result);
    }

    public static String domain(String value) {
        String host = value == null ? "" : value.strip().toLowerCase(Locale.ROOT);
        if (host.length() > 180 || !HOST.matcher(host).matches()
                || host.endsWith(".local") || host.endsWith(".localhost") || host.endsWith(".internal")) {
            throw new IllegalArgumentException("domain");
        }
        return host;
    }

    public static String link(String url, String domain) {
        if (url == null || url.length() > 400) throw new IllegalArgumentException("url");
        URI uri = URI.create(url);
        String host = domain(domain);
        if (!"https".equalsIgnoreCase(uri.getScheme()) || !host.equalsIgnoreCase(uri.getRawAuthority())
                || uri.getRawFragment() != null || !uri.normalize().equals(uri)
                || uri.getPath().contains("..") || uri.getPath().contains("\\")
                || uri.getQuery() != null && !uri.getQuery().matches("(?:id|articleId|item|p)=[a-zA-Z0-9_-]{1,80}")) {
            throw new IllegalArgumentException("url");
        }
        return "https://" + host + uri.getRawPath() + (uri.getRawQuery() == null ? "" : "?" + uri.getRawQuery());
    }

    public static String fingerprint(String text) {
        return normalize(text).replaceAll("[\\p{P}\\p{Z}\\s]+", "");
    }

    public static boolean allowed(String text) {
        String rest = FRAME_RATE.matcher(specText(text)).replaceAll("");
        rest = MEASUREMENT.matcher(rest).replaceAll("").replace(" ", "");
        return !INSTRUCTION_ACTION.matcher(rest).find() && !EXCLUDED.matcher(TECH_TERM.matcher(rest).replaceAll(" ")).find();
    }

    private static String specText(String text) {
        return normalize(text).replaceAll("\\p{Cf}", "").replaceAll("[\\p{Z}\\s]+", " ");
    }

    private static List<String> frameRates(String text) {
        return FRAME_RATE.matcher(specText(text)).results().map(m -> m.group(1)+"@"+m.group(2)).toList();
    }

    private static String comparison(String value) {
        return value.replace("不超过","<=").replace("不高于","<=").replace("不大于","<=")
                .replace("不低于",">=").replace("不少于",">=").replace("不小于",">=")
                .replace("小于","<").replace("大于",">").replace("等于","=")
                .replace("≤","<=").replace("≥",">=").replace("低于","<").replace("高于",">");
    }

    private static Set<String> facts(String text, boolean full) {
        String normalized = Normalizer.normalize(text,Normalizer.Form.NFKC)
                .replaceAll("[\\p{Z}\\s]+"," ").replaceAll("([248])k(?= ?@| \\d+ ?(?:fps|FPS|帧))","$1K")
                .replaceAll("(720|1080|2160)P(?= ?@| \\d+ ?(?:fps|FPS|帧))","$1p")
                .replaceAll("(?<=\\d)( ?)(m|km|米|公里|千米|帧|MB|Mb) ?/ ?(s|h|小时|秒)(?![A-Za-z0-9])","$1$2/$3");
        var matcher = FACTS.matcher(normalized);
        Set<String> facts = new HashSet<>();
        while (matcher.find()) {
            if (matcher.group("unit") != null) {
                var amount = matcher.group("amount").replace(" ","").replace('负','-').replace('−','-');
                var bound = matcher.group("bound");
                var suffix = matcher.group("suffix");
                String measure = amount + UNITS.get(matcher.group("unit"));
                if (!full || (bound == null && suffix == null)) facts.add(measure);
                if (bound != null) addBound(facts,matcher.group("timing"),comparison(bound)+measure);
                if (suffix != null && (full || !"以内".equals(suffix))) {
                    String qualifier = switch (suffix) {
                        case "以上","及以上" -> ">=";
                        case "以下","及以下","以内" -> "<=";
                        default -> suffix;
                    };
                    addBound(facts,matcher.group("timing"),qualifier+measure);
                }
            } else if (full || matcher.group().chars().anyMatch(Character::isDigit)) {
                // 保留型号和版本整体，避免将 AX-20、V2.10 拆成可分别重组的数字。
                facts.add(matcher.group());
            }
        }
        return facts;
    }

    // 同一材料里，响应时间的上限不能拿来证明图传时延的上限。
    private static void addBound(Set<String> facts, String timing, String limit) {
        facts.add(limit);
        if (timing != null) facts.add(("响应时间".equals(timing) ? timing : "时延") + limit);
    }

    public static boolean consistent(String evidence, NewsIntelligence.Draft draft) {
        if (evidence == null || draft == null || draft.body() == null || draft.title() == null
                || draft.title().strip().length() < 5 || draft.title().length() > 60
                || draft.body().length() > 300 || draft.body().strip().codePoints().count() < MIN_BRIEF_LENGTH) return false;
        String written = draft.title() + "\n" + draft.body();
        if (!allowed(evidence) || !allowed(written)) return false;
        if (!frameRates(evidence).containsAll(frameRates(written))) return false;
        return facts(evidence,false).containsAll(facts(written,false));
    }

    /** 事实复核还检查字母标识、中文数量和明确限定，不能借单位等价改变型号、版本或方向。 */
    public static boolean supportedFacts(String evidence, NewsIntelligence.Draft draft) {
        if (!consistent(evidence,draft)) return false;
        String written = draft.title()+"\n"+draft.body();
        return facts(evidence,true).containsAll(facts(written,true))
                && !familyConflict(evidence) && !familyConflict(draft.title()) && !familyConflict(draft.body())
                && models(evidence).containsAll(models(written))
                && productClaims(evidence).containsAll(productClaims(written));
    }

    // 保留完整机型及变体，避免将相邻产品的系列、代次和 Pro 等后缀重组。
    private static final String FAMILY = "mavic|air|mini|matrice|avata|inspire";
    private static final Pattern MODEL = Pattern.compile(
            "(?<![a-z0-9])(?:dji *)?((?:(?:mavic *air|" + FAMILY + "|evo|hero|osmo *(?:action|pocket)) *\\d+[a-z]?"
            + "|[a-z]{1,8}-?\\d{1,5}[a-z]?)(?: *(?:pro|classic|cine|rtk|enterprise|thermal|ultra|max|plus|lite|zoom|black)){0,2})"
            + "(?![a-z0-9-]|\\.\\d)", Pattern.CASE_INSENSITIVE);
    private static final Pattern MEMBERS = Pattern.compile(
            "(" + FAMILY + ") *系列(?:机型)? *(?:\\(|含|包括|包含|涵盖|例如|如|:)([^)。;!?\\n]{1,160})");
    private static final Pattern BELONGS = Pattern.compile(
            "^ *(?:属于|归属|归入|归为|隶属|是) *(?:大疆 *)?(?:dji *)?(" + FAMILY + ") *系列");
    private static final Pattern COMPATIBILITY = Pattern.compile("(不|无法|未|不能|没有|并非|不曾)?(兼容|适配|适用于|支持|搭载)");

    private static Set<String> models(String text) {
        return MODEL.matcher(specText(text)).results().map(m -> m.group(1).replace(" ","")).collect(Collectors.toSet());
    }

    // 大疆产品目录将 Mavic Air 2 列在 Air 系列。只检查明确的归属关系，不能把并列当作归类。
    private static String family(String model) {
        String prefix = model.replaceFirst("[0-9].*", "");
        return prefix.equals("mavicair") ? "air" : prefix;
    }

    private static boolean familyConflict(String text) {
        String normal = specText(text);
        var lists = MEMBERS.matcher(normal);
        while (lists.find()) {
            for (String model : models(lists.group(2))) {
                String family = family(model);
                if (family.matches(FAMILY) && !family.equals(lists.group(1))) return true;
            }
        }
        var named = MODEL.matcher(normal);
        while (named.find()) {
            String family = family(named.group(1).replace(" ",""));
            var relation = BELONGS.matcher(normal).region(named.end(),normal.length());
            if (family.matches(FAMILY) && relation.find() && !family.equals(relation.group(1))) return true;
        }
        return false;
    }

    /** 引文标题明确写了另一款产品时，不能用来佐证当前机型的适配关系。 */
    public static boolean productEvidence(String title, String evidence, NewsIntelligence.Hit... sources) {
        if (familyConflict(title) || familyConflict(evidence)) return false;
        Set<String> mentioned = models(evidence);
        if (!mentioned.containsAll(models(title))) return false;
        if (!mentioned.isEmpty() && COMPATIBILITY.matcher(evidence).find()) {
            for (var source : sources) {
                if (source == null) continue;
                Set<String> cited = models(source.title());
                if (!cited.isEmpty() && java.util.Collections.disjoint(cited,mentioned)) return false;
            }
        }
        return true;
    }

    private static Set<String> productClaims(String text) {
        Set<String> claims = new HashSet<>();
        for (String part : Normalizer.normalize(text,Normalizer.Form.NFKC).split("[,;。!?\\n]")) {
            Set<String> named = models(part);
            if (named.isEmpty()) continue;
            var relations = COMPATIBILITY.matcher(part).results().toList();
            var subjects = relations.isEmpty() ? Set.<String>of() : models(part.substring(0,relations.getFirst().start()));
            String subject = subjects.size()==1 ? subjects.iterator().next() : "";
            for (int i=0; i<relations.size(); i++) {
                var relation = relations.get(i);
                int end = i+1 < relations.size() ? relations.get(i+1).start() : part.length();
                String direction = relation.group(1) == null ? "适配" : "不适配";
                for (String object : models(part.substring(relation.end(),end))) {
                    if ("搭载".equals(relation.group(2))) {
                        // A 搭载 B 可佐证 B 适配 A。未搭载不代表不兼容。
                        claims.add(subject + relation.group() + object);
                        if (!subject.isEmpty() && relation.group(1)==null) claims.add(object + "适配" + subject);
                    } else claims.add(subject + direction + object);
                }
            }
            // 只对明确单一对象的分句绑定量值。复杂并列与条件留给同一次终审。
            if (named.size() == 1) {
                String model = named.iterator().next();
                String details = MODEL.matcher(part).replaceAll(" ");
                for (String fact : facts(details,true)) {
                    if (fact.chars().anyMatch(Character::isDigit)) claims.add(model + ":" + fact);
                }
                for (String pair : frameRates(details)) claims.add(model + ":" + pair);
            }
        }
        return claims;
    }

    private static String normalize(String text) {
        return Normalizer.normalize(text, Normalizer.Form.NFKC).toLowerCase(Locale.ROOT);
    }
}
