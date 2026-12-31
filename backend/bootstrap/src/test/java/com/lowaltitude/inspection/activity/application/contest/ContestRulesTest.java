package com.lowaltitude.inspection.activity.application.contest;

import static com.lowaltitude.inspection.activity.application.contest.ContestRules.*;
import static org.assertj.core.api.Assertions.*;

import com.lowaltitude.inspection.ops.common.OpsException;
import java.util.HashMap;
import java.util.Set;
import org.junit.jupiter.api.Test;

class ContestRulesTest {
    @Test
    void onlyExplicitApprovedReportHostsAndTypedFiles() {
        var hosts=Set.of("mp.weixin.qq.com");
        var input=defaults();
        assertThat(validate(input,hosts,new HashMap<>()).get("dedicated").asBoolean()).isFalse();
        for(String bad: new String[]{"http://mp.weixin.qq.com/", "https://mp.weixin.qq.com.example.org/",
                "https://user@mp.weixin.qq.com/", "https://mp.weixin.qq.com:9443/", "javascript:void(0)"}) {
            assertThatThrownBy(()->external(bad,hosts)).isInstanceOf(OpsException.class);
        }
        assertThat(external("https://mp.weixin.qq.com/s/abc",hosts)).isEqualTo("https://mp.weixin.qq.com/s/abc");
        input.put("background","https://example.org/a.png");
        assertThatThrownBy(()->validate(input,hosts,new HashMap<>())).hasMessage("CONTEST_FILE");
    }

    @Test
    void checksRosterConsentLimitsAndPresence() {
        var rules=defaults().put("size",2);
        rules.putArray("fields").add("姓名").add("身份证号码");
        assertThatThrownBy(()->validate(rules,Set.of(),new HashMap<>())).hasMessage("CONTEST_INVALID");
        rules.putArray("fields").add("姓名").add("学校");
        var body=parse("""
            {"members":[{"name":"甲","school":"一校","minor":true},{"name":"乙","school":"二校"}],
             "consent":true}
            """);
        assertThatThrownBy(()->ContestPlayers.roster(rules,body)).hasMessage("CONTEST_CONSENT");
        body.put("guardianConfirmed",true);
        assertThat(ContestPlayers.roster(rules,body).size()).isEqualTo(2);
        rules.put("size",20);
        assertThatThrownBy(()->ContestPlayers.roster(rules,body)).hasMessage("CONTEST_INVALID");
        assertThat(ContestPlayers.present(JSON.createArrayNode().add(1),2).toString()).isEqualTo("[1]");
        assertThatThrownBy(()->ContestPlayers.present(JSON.createArrayNode().add(0).add(0),2)).hasMessage("CONTEST_PROOF");
        assertThatThrownBy(()->ContestPlayers.present(JSON.createArrayNode(),2)).hasMessage("CONTEST_PROOF");
    }
}
