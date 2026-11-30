package com.lowaltitude.inspection.identity.application.account;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;

import java.time.Clock;

import com.lowaltitude.inspection.identity.infrastructure.persistence.AccountMapper;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;

/** identity.sms.provider = aliyun 的装配：四项都填才有适配器；缺一项启动失败，异常消息只说配置名，不带值。 */
class IdentityAccountPortsSmsConfigurationTest {

    private static final String SECRET = "SecretValueMustNotLeak";

    private final IdentityAccountPortsConfiguration configuration = new IdentityAccountPortsConfiguration();
    private final AccountMapper mapper = mock(AccountMapper.class);
    private final Clock clock = Clock.systemUTC();

    @Test
    void aliyunIsWiredInAnyProfileWhenEverythingIsConfigured() {
        for (String profile : new String[]{"prod", "dev"}) {
            MockEnvironment environment = new MockEnvironment();
            environment.setActiveProfiles(profile);
            assertThat(configuration.accountSmsGateway("aliyun", mapper, clock, environment,
                    "LTAI5tKeyId", SECRET, "低空平台", "SMS_100001", "https://dysmsapi.aliyuncs.com"))
                    .isInstanceOf(AliyunSmsGateway.class);
        }
    }

    @Test
    void aMissingAliyunSettingStopsStartupAndNamesOnlyTheKey() {
        MockEnvironment environment = new MockEnvironment();
        String[][] cases = {
                {"", SECRET, "签名", "SMS_1", "https://dysmsapi.aliyuncs.com", "identity.sms.aliyun.access-key-id"},
                {"LTAI5tKeyId", "", "签名", "SMS_1", "https://dysmsapi.aliyuncs.com", "identity.sms.aliyun.access-key-secret"},
                {"LTAI5tKeyId", SECRET, " ", "SMS_1", "https://dysmsapi.aliyuncs.com", "identity.sms.aliyun.sign-name"},
                {"LTAI5tKeyId", SECRET, "签名", "", "https://dysmsapi.aliyuncs.com", "identity.sms.aliyun.template-code"},
                {"LTAI5tKeyId", SECRET, "签名", "SMS_1", "", "identity.sms.aliyun.endpoint"},
        };
        for (String[] c : cases) {
            assertThatThrownBy(() -> configuration.accountSmsGateway("aliyun", mapper, clock, environment,
                    c[0], c[1], c[2], c[3], c[4]))
                    .isInstanceOf(IllegalStateException.class)
                    .hasMessageContaining(c[5])
                    .satisfies(failure -> assertThat(failure.getMessage())
                            .doesNotContain(SECRET).doesNotContain("LTAI5tKeyId").doesNotContain("SMS_1"));
        }
        assertThatThrownBy(() -> configuration.accountSmsGateway("aliyun", mapper, clock, environment,
                "LTAI5tKeyId", SECRET, "签名", "SMS_1", "not a url"))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("identity.sms.aliyun.endpoint");
    }

    @Test
    void aliyunSettingsAreIgnoredForOtherProviders() {
        MockEnvironment environment = new MockEnvironment();
        environment.setActiveProfiles("prod");
        // provider 不是 aliyun：即使阿里云配置空着也不报错，仍按原来的规则（非 dev 一律 503）。
        assertThat(configuration.accountSmsGateway("none", mapper, clock, environment, "", "", "", "", ""))
                .isInstanceOf(FakeSmsGateway.Unavailable.class);
        assertThat(configuration.accountSmsGateway("fake", mapper, clock, environment, "", "", "", "", ""))
                .isInstanceOf(FakeSmsGateway.Unavailable.class);
    }
}
