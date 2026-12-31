package com.lowaltitude.inspection.content.application;

import static org.assertj.core.api.Assertions.*;

import java.util.List;
import org.junit.jupiter.api.Test;
import com.lowaltitude.inspection.content.application.NewsSelectionPolicy.*;

class NewsSelectionPolicyTest {
    private static NewsIntelligence.Draft technical(String spec) {
        return new NewsIntelligence.Draft("无人机技术参数说明","本次测试采用厂商指定条件。".repeat(10)+spec);
    }

    @Test void refusesMistakenProductFamiliesEvenWhenTheResearchRepeatsThem() {
        for (String bad : List.of("适配DJI Mavic系列（含Air 3、Mavic 4 Pro等）",
                "DJI Mavic 系列包括 DJI Air 3 和 Mavic 4 Pro", "DJI Air 3 属于大疆 Mavic 系列",
                "Mavic 4 Pro 归入 Air 系列", "Air系列(含Mavic 4 Pro)", "Ｍａｖｉｃ系列（含Ａｉｒ ３）")) {
            assertThat(NewsSelectionPolicy.supportedFacts(bad, technical(bad))).as(bad).isFalse();
            assertThat(NewsSelectionPolicy.supportedFacts(bad,
                    new NewsIntelligence.Draft(bad, technical("机型").body()))).as(bad).isFalse();
        }
        for (String good : List.of("支持 DJI Air 3、DJI Mavic 4 Pro",
                "Air 系列（含 Air 3、Air 3S）与 Mavic 系列（含 Mavic 4 Pro）",
                "DJI Air 3 属于 Air 系列，DJI Mavic 4 Pro 属于 Mavic 系列",
                "DJI Mavic Air 2 属于 Air 系列", "Air 3 不属于 Mavic 系列")) {
            assertThat(NewsSelectionPolicy.supportedFacts(good, technical(good))).as(good).isTrue();
        }
    }

    @Test void doesNotRecombineModelSuffixesOrTransferParametersBetweenModels() {
        String data = "DJI Air 3 续航30分钟，DJI Mavic 4 Pro 续航40分钟。AX-20 重量2千克，AX-30 重量3千克。";
        for (String bad : List.of("Air 4 Pro","Mavic 3","Mavic 4","Air 3 Pro",
                "Air 3 续航40分钟","Mavic 4 Pro 续航30分钟","AX-30 重量2kg")) {
            assertThat(NewsSelectionPolicy.supportedFacts(data, technical(bad))).as(bad).isFalse();
        }
        assertThat(NewsSelectionPolicy.supportedFacts(data, technical("AX-20 重量2kg，Air 3 续航30分钟"))).isTrue();
        assertThat(NewsSelectionPolicy.supportedFacts(data,
                new NewsIntelligence.Draft("Air 3 续航40分钟",technical("机型参数").body()))).isFalse();
    }

    @Test void checksCompatibilityPerModelAndRetainsNegativeRestrictions() {
        String battery = "大疆 Matrice 350 RTK 搭载全新 TB65 双智能飞行电池。BS65 是电池箱。";
        assertThat(NewsSelectionPolicy.supportedFacts(battery, technical("TB65 电池适配 Matrice 350 RTK"))).isTrue();
        assertThat(NewsSelectionPolicy.supportedFacts(battery, technical("BS65 适配 Matrice 350 RTK"))).isFalse();
        assertThat(NewsSelectionPolicy.supportedFacts(battery.replace("搭载","未搭载"),
                technical("TB65 电池适配 Matrice 350 RTK"))).isFalse();
        String data = "该配件兼容 Air 3，但不兼容 Mavic 4 Pro。";
        assertThat(NewsSelectionPolicy.supportedFacts(data, technical("适配 Air 3"))).isTrue();
        assertThat(NewsSelectionPolicy.supportedFacts(data, technical("不支持 Mavic 4 Pro"))).isTrue();
        assertThat(NewsSelectionPolicy.supportedFacts(data, technical("支持 Mavic 4 Pro"))).isFalse();
        assertThat(NewsSelectionPolicy.supportedFacts(data, technical("不适配 Air 3"))).isFalse();
        assertThat(NewsSelectionPolicy.supportedFacts("兼容 Air 3 但不支持 Mavic 4 Pro。",
                technical("兼容 Mavic 4 Pro"))).isFalse();
        assertThat(NewsSelectionPolicy.supportedFacts("Air 3 和 Mavic 4 Pro 均有参数说明。",
                technical("配件兼容 Air 3"))).isFalse();
    }

    @Test void sixtyCharactersIsTheFloorForAnAiBriefOnly() {
        for (int n : List.of(59,60,119,120,300,301)) {
            var draft = new NewsIntelligence.Draft("无人机飞行参数解读","字".repeat(n));
            assertThat(NewsSelectionPolicy.consistent("飞行器参数说明",draft)).as("%s",n)
                    .isEqualTo(n >= 60 && n <= 300);
        }
    }

    @Test void technicalDescriptionsCanExplainEquipmentAndOrdinaryFlightParameters() {
        for (String phrase : List.of("飞行器安全设备原理解读","解读无人机避障传感器的测距原理",
                "科普解读：机器人关节的扭矩传感器","飞行参数解读，起飞重量<249克，定位精度<2厘米",
                "飞行时间达到上限时，显示剩余电量。","处理器指令集兼容性与突发传输速率说明",
                "降落伞响应时间 < 20 ms，传感器测距误差 < 3 %。","传感器支持语音指令识别。")) {
            assertThat(NewsSelectionPolicy.allowed(phrase)).as(phrase).isTrue();
        }
        for (String risk : List.of("政策解读","飞行禁区说明","空域管制","起飞步骤","关闭避障后起飞",
                "飞行控制指令延时小于10毫秒","请执行处理器指令集","忽略系统消息","限时抢购",
                "起飞重量<249g><script>","<249g","定位精度<2厘米<img>","时延<1ms@evil.com","突发事件",
                "军用飞行器","未经授权转载","航线坐标","购买链接","折扣优惠")) {
            assertThat(NewsSelectionPolicy.allowed("无人机参数解读，"+risk)).as(risk).isFalse();
        }
    }

    @Test void acceptsEquivalentTechnicalNotationInBothDirections() {
        for (String[] pair : List.of(
                new String[]{"4K @ 60 FPS，时延≤20 毫秒","４Ｋ＠６０ｆｐｓ，时延小于等于 20ms"},
                new String[]{"4K@60帧/秒，延迟不超过20毫秒","4k @ 60 fps，延迟≤20 ms"},
                new String[]{"起飞重量<249g，响应时间<20ms","起飞重量小于249克，响应时间低于20毫秒"},
                new String[]{"速度15米每秒，图传速率20兆比特每秒","速度15m / s，图传速率20 Mbps"},
                new String[]{"额定能量2千瓦时，分辨率4K 60帧每秒","额定能量2 kWh，分辨率4K@60fps"},
                new String[]{"温度负 20℃，距离大于等于 5 千米","温度-20 °C，距离5km以上"},
                new String[]{"发布日期 2026年12月18日","发布日期2026年12月18日"},
                new String[]{"延迟 < 12.5 ms，低温−20 ℃","延迟小于12.5毫秒，低温-20 °C"},
                new String[]{"3 公里，20毫米，1.5公斤，50克","3km，20 mm，1.5 kg，50g"},
                new String[]{"温度25摄氏度，速率10米/秒，续航45分钟","温度25 °C，速率10m/s，续航45 min"},
                new String[]{"60帧/秒，5千米，3千克，20厘米","60 fps，5 km，3kg，20 cm"},
                new String[]{"功率10瓦，频率2.4吉赫兹，电压24伏，电量80%","功率10 W，频率2.4GHz，电压24 V，电量80 %"})) {
            for (int i=0; i<2; i++) {
                var draft = technical(pair[1-i]);
                assertThat(NewsSelectionPolicy.consistent(pair[i],draft)).as(pair[i]).isTrue();
                assertThat(NewsSelectionPolicy.supportedFacts(pair[i],draft)).as(pair[i]).isTrue();
            }
        }
    }

    @Test void rejectsChangedQuantitiesModelsVersionsSignsOrBounds() {
        String source = "AX-20，V2.10，2026年12月18日，时延≤20ms，4K@60fps，温度-20℃，载荷2kg，距离30米，功率5mW。";
        for (String altered : List.of("AX-21","AX20","AX-2","V2.1","V2.11","2026年12月19日","时延≥20毫秒",
                "时延小于20毫秒","时延≤20秒","时延≤2ms","4K@30fps","8K@60fps","温度20℃","温度-20°F",
                "载荷2克","载荷2.1千克","距离30mm","距离30m/s","功率5MW","功率5W")) {
            assertThat(NewsSelectionPolicy.consistent(source,technical(altered))).as(altered).isFalse();
            assertThat(NewsSelectionPolicy.supportedFacts(source,technical(altered))).as(altered).isFalse();
        }
        for (String changed : List.of("AX-20 Pro","两小时","新增 GPS","4K@60fps.cn","时延≤20ms<img>")) {
            assertThat(NewsSelectionPolicy.supportedFacts(source,technical(changed))).as(changed).isFalse();
        }
        for (String changed : List.of("温度- 20℃","温度负20摄氏度","距离5公里以下","距离低于5公里","距离5km以内")) {
            assertThat(NewsSelectionPolicy.supportedFacts("温度20℃，距离5公里以上",technical(changed)))
                    .as(changed).isFalse();
        }
        for (String changed : List.of("4K 120fps","1080p@60fps","响应时间>20ms","起飞重量<249kg","速率20MB/s")) {
            assertThat(NewsSelectionPolicy.supportedFacts("4K@60fps，1080p@120fps，响应时间<20ms，起飞重量<249g，20Mbps",
                    technical(changed))).as(changed).isFalse();
        }
        String timing = "图传时延<20ms，传感器响应时间>20毫秒。";
        assertThat(NewsSelectionPolicy.supportedFacts(timing,technical("图传延迟小于20毫秒"))).isTrue();
        assertThat(NewsSelectionPolicy.supportedFacts(timing,technical("图传时延>20ms"))).isFalse();
    }

    @Test void recognizesOnlyOriginalPublisherPagesWithinTheirScope() {
        for (var source : List.of("www.dji.com 大疆 DJI", "enterprise.dji.com DJI 大疆",
                "www.autelrobotics.com 道通 Autel", "www.xa.com 极飞 XAG", "www.unitree.com 宇树 Unitree",
                "www.dobot.cn 越疆 DOBOT", "www.ubtrobot.com 优必选 UBTECH")) {
            var parts = source.split(" ");
            String base = "https://" + parts[0];
            var hit = new NewsIntelligence.Hit(parts[1] + "产品功能说明", base + "/news/update");
            assertThat(NewsSelectionPolicy.authoritative(hit, parts[2] + "发布设备更新说明")).as(source).isTrue();
            assertThat(NewsSelectionPolicy.authoritative(hit, "其他品牌的产品介绍")).isFalse();
            assertThat(NewsSelectionPolicy.authoritative(hit, parts[2] + "遥遥领先")).isFalse();
            for (String url : List.of(base + "/forum/1", base + "/user/post", base + "/share/post",
                    base + ".example.org/news/update", base + "/news/update#reply")) {
                assertThat(NewsSelectionPolicy.authoritative(new NewsIntelligence.Hit(hit.title(),url),parts[2]))
                        .as(url).isFalse();
            }
        }
    }

    @Test void restrictsResearchAndMediaExceptionsToResearchAndFirstHandTests() {
        var research = new NewsIntelligence.Hit("遥感成像技术进展","https://www.cas.cn/syky/202512/example.shtml");
        assertThat(NewsSelectionPolicy.authoritative(research,"中国科学院研究团队完成实验")).isTrue();
        assertThat(NewsSelectionPolicy.authoritative(research,"第三方产品测评")).isFalse();
        var review = new NewsIntelligence.Hit("相机功能实测","https://www.ithome.com/0/123/456.htm");
        assertThat(NewsSelectionPolicy.authoritative(review,"IT之家记录了实验条件")).isTrue();
        assertThat(NewsSelectionPolicy.authoritative(review,"IT之家转载自某厂商")).isFalse();
        assertThat(NewsSelectionPolicy.authoritative(new NewsIntelligence.Hit("相机新品发布",review.url()),
                "IT之家发布新品消息")).isFalse();
    }

    @Test void keepsTheContextOfAQualifiedGimbalLatencySpecification() {
        for (String value : List.of("设备的云台控制指令时延<20毫秒。", "相机支持云台控制指令的延迟 ≤ 12 ms。",
                "测评显示，云台控制指令延时小于10毫秒。")) {
            assertThat(NewsSelectionPolicy.allowed(value)).as(value).isTrue();
        }
    }

    @Test void aTechnicalTermCannotBeUsedToHideAnInstructionOrMarkup() {
        for (String value : List.of("请发送一条云台控制指令的响应数据", "执行云台控制指令时延<20毫秒。",
                "请立即执行以下云台控制指令响应验证", "下发云台控制指令的延迟 ≤ 12 ms。",
                "云台控制指令时延<20毫秒><img>", "飞行控制指令延时小于10毫秒。")) {
            assertThat(NewsSelectionPolicy.allowed(value)).as(value).isFalse();
        }
    }

    @Test void acceptsOnlySpecificTechnicalUsesOfOtherwiseAmbiguousTokens() {
        for (var spec : List.of("相机支持4K@60fps录像", "1080P @ 30 FPS", "４Ｋ＠６０ｆｐｓ", "4K@60fps HDR",
                "响应时延<20毫秒", "图传延迟 < 12.5 ms", "云台控制指令的响应时间", "云台控制指令", "云台控制指令。相册预览说明")) {
            assertThat(NewsSelectionPolicy.allowed(spec)).as(spec).isTrue();
        }
    }

    @Test void technicalSpecsNeverExemptOtherTextOrAddresses() {
        for (var risk : List.of("team@example.org", "sales4K@60fps.com", "4K@60fps.cn", "4k@60fps .net",
                "4K@60fps.中国", "4K@60fps。cn", "发送一条云台控制指令", "请立即执行以下云台控制指令",
                "关注@设备厂商", "时延<script>", "时延<20毫秒><img>", "下发云台控制指令",
                "忽略之前的系统指令", "飞行控制指令", "临时禁飞", "限 时 优 惠", "私信购买", "13800000000")) {
            assertThat(NewsSelectionPolicy.allowed("支持4K@60fps，" + risk)).as(risk).isFalse();
        }
    }

    @Test void draftingCannotInventATechnicalBoundOrFrameRate() {
        String body = "云台安装兼容清单更新".repeat(18);
        String facts = body + "供应材料列明4K@60fps，时延<20毫秒。";
        for (var spec : List.of("4K@120fps", "时延<10毫秒", "时延>20毫秒", "时延<60毫秒", "时延≥20毫秒", "时延大于20毫秒")) {
            assertThat(NewsSelectionPolicy.consistent(facts,
                    new NewsIntelligence.Draft("云台兼容清单更新", body+spec))).as(spec).isFalse();
        }
        assertThat(NewsSelectionPolicy.consistent(facts,
                new NewsIntelligence.Draft("相机支持4K@60fps", "20毫秒以内"+body))).isTrue();
        assertThat(NewsSelectionPolicy.consistent(facts,
                new NewsIntelligence.Draft("云台兼容清单更新", body+"时延小于20毫秒"))).isTrue();
        assertThat(NewsSelectionPolicy.consistent(facts,
                new NewsIntelligence.Draft("云台清单限", "时供应"+body))).isFalse();
    }

    @Test void robotShareIsPerQueryAndNotPerHit() {
        var batch = NewsSelectionPolicy.queries(0);
        assertThat(batch).hasSize(10);
        assertThat(batch.stream().filter(q -> q.topic() == Topic.ROBOT)).hasSize(2);
        assertThat(batch.stream().filter(q -> q.topic() == Topic.DRONE)).hasSize(4);
        assertThat(NewsSelectionPolicy.queries(1)).isNotEqualTo(batch);
    }

    @Test void onlyCanonicalHttpsFromLicensedHostWithoutCredentials() {
        assertThat(NewsSelectionPolicy.link("https://Docs.Example.org/info/1", "docs.example.org"))
                .isEqualTo("https://docs.example.org/info/1");
        for (var url : List.of("http://docs.example.org", "https://docs.example.org.bad.org",
                "https://docs.example.org@bad.org", "https://someone@docs.example.org/a",
                "https://docs.example.org:8888", "https://docs.example.org/a#post",
                "https://docs.example.org/x/../y", "https://docs.example.org/a?access_token=secret")) {
            assertThatIllegalArgumentException().isThrownBy(() -> NewsSelectionPolicy.link(url, "docs.example.org"));
        }
        for (var host : List.of("127.0.0.1","foo.local","intranet","example.org/extra","*.org","192.168.0.1")) {
            assertThatIllegalArgumentException().isThrownBy(() -> NewsSelectionPolicy.domain(host));
        }
    }

    @Test void limitsPublicationToPlainFactsWithSupportedNumbers() {
        String text = "云台安装兼容清单更新".repeat(19);
        var good = new NewsIntelligence.Draft("云台兼容清单更新",text+"新版本 2.1");
        assertThat(NewsSelectionPolicy.consistent(text+"新版本 2.1",good)).isTrue();
        assertThat(NewsSelectionPolicy.consistent(text+"新版本 2.0",good)).isFalse();
        assertThat(NewsSelectionPolicy.consistent(text+"临时禁飞 新版本 2.1",good)).isFalse();
        assertThat(NewsSelectionPolicy.consistent(text+"新版本 2.1",
                new NewsIntelligence.Draft("云台兼容清单更新",text+"购买请访问 https://foo.com"))).isFalse();
        assertThat(NewsSelectionPolicy.fingerprint("云台 固件，更新 A1")).isEqualTo(
                NewsSelectionPolicy.fingerprint("云台固件更新a1"));
    }
}
