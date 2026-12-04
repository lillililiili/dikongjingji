package com.lowaltitude.inspection.identity.application.account;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;

import java.nio.file.Path;
import java.time.Clock;

import com.lowaltitude.inspection.identity.infrastructure.persistence.AccountMapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.mock.env.MockEnvironment;

class SmsProviderConfigurationTest {
    @Test
    void oneShotProviderRequiresAnIsolatedDevProfileAndItsOwnPhoneSignAndMarker(@TempDir Path temp) {
        var configuration = new IdentityAccountPortsConfiguration();
        var environment = new MockEnvironment();
        var mapper = mock(AccountMapper.class);
        var clock = Clock.systemUTC();
        environment.setProperty("identity.sms.pnvs.test-phone", "13900001111");
        environment.setProperty("identity.sms.pnvs.sign-name", "测试签名");
        environment.setProperty("identity.sms.pnvs.attempt-file", temp.resolve("attempt").toString());
        for (String[] profiles : new String[][]{{"default"}, {"prod"}, {"staging"}, {"prod", "dev"}, {"dev", "staging"}}) {
            environment.setActiveProfiles(profiles);
            assertThatThrownBy(() -> configuration.accountSmsGateway("aliyun-pnvs-test", mapper, clock, environment,
                    "id", "secret", "", "", "")).isInstanceOf(IllegalStateException.class);
        }
        environment.setActiveProfiles("dev");
        assertThat(configuration.accountSmsGateway("aliyun-pnvs-test", mapper, clock, environment, "id", "secret",
                "", "", "")).isInstanceOf(AliyunPnvsTestSmsGateway.class);
        environment.setProperty("identity.sms.pnvs.test-phone", "");
        assertThatThrownBy(() -> configuration.accountSmsGateway("aliyun-pnvs-test", mapper, clock, environment,
                "id", "secret", "", "", "")).isInstanceOf(IllegalStateException.class);
        verifyNoInteractions(mapper);
    }

    @Test
    void fakeDeliveryRequiresBothDevProfileAndExplicitFakeProvider() {
        var configuration = new IdentityAccountPortsConfiguration();
        var mapper = mock(AccountMapper.class);
        var clock = Clock.systemUTC();
        var environment = new MockEnvironment();
        for (String[] profiles : new String[][]{{"default"}, {"prod"}, {"staging"}, {"prod", "dev"}, {"dev", "staging"}}) {
            environment.setActiveProfiles(profiles);
            var sms = configuration.accountSmsGateway("fake", mapper, clock, environment, "", "", "", "", "");
            assertThatThrownBy(() -> sms.send("13800000000", "test"))
                    .isInstanceOf(AccountPorts.SmsUnavailableException.class);
        }
        verifyNoInteractions(mapper);
        environment.setActiveProfiles("dev");
        assertThat(configuration.accountSmsGateway("none", mapper, clock, environment, "", "", "", "", ""))
                .isInstanceOf(FakeSmsGateway.Unavailable.class);
        assertThat(configuration.accountSmsGateway("fake", mapper, clock, environment, "", "", "", "", "")).isInstanceOf(FakeSmsGateway.class);
    }
}
