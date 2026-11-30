package com.lowaltitude.inspection.notification.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;

import java.util.function.Supplier;

import com.lowaltitude.inspection.notification.infrastructure.persistence.PushDeviceMapper;
import com.lowaltitude.inspection.notification.infrastructure.push.DisabledPushGateway;
import com.lowaltitude.inspection.notification.infrastructure.push.FakePushGateway;
import com.lowaltitude.inspection.notification.infrastructure.push.GetuiPushGateway;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;

/** notification.push.provider 的装配：getui 在任何 profile 下都是真实适配器且凭据缺一不可；fake 只在 dev；其余不推送。 */
class NotificationPushConfigurationTest {

    private static final String ENDPOINT = "https://restapi.getui.com/v2";

    private final PushDeviceMapper mapper = mock(PushDeviceMapper.class);
    private final MockEnvironment environment = new MockEnvironment();

    @Test
    void getuiIsChosenInEveryProfileWhenTheCredentialsAreComplete() {
        for (String profile : new String[]{"default", "dev", "prod"}) {
            environment.setActiveProfiles(profile);
            assertThat(NotificationApplicationConfiguration.choosePushGateway(environment, mapper, "getui",
                    () -> GetuiPushGateway.Settings.require("app", "key", "secret", ENDPOINT)))
                    .isInstanceOf(GetuiPushGateway.class);
        }
    }

    @Test
    void getuiWithAMissingCredentialRefusesToStartAndNamesOnlyTheProperty() {
        environment.setActiveProfiles("prod");
        assertThatThrownBy(() -> NotificationApplicationConfiguration.choosePushGateway(environment, mapper, "getui",
                () -> GetuiPushGateway.Settings.require("app-1", "key-1", "", ENDPOINT)))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("notification.push.getui.master-secret")
                .hasMessageNotContaining("key-1")
                .hasMessageNotContaining("app-1");
        assertThatThrownBy(() -> NotificationApplicationConfiguration.choosePushGateway(environment, mapper, "getui",
                () -> GetuiPushGateway.Settings.require("", "key-1", "secret-1", ENDPOINT)))
                .hasMessageContaining("notification.push.getui.app-id")
                .hasMessageNotContaining("secret-1");
    }

    @Test
    void fakeOnlyInDevAndEverythingElseIsDisabled() {
        environment.setActiveProfiles("dev");
        assertThat(NotificationApplicationConfiguration.choosePushGateway(environment, mapper, "fake", untouched()))
                .isInstanceOf(FakePushGateway.class);
        assertThat(NotificationApplicationConfiguration.choosePushGateway(environment, mapper, "none", untouched()))
                .isInstanceOf(DisabledPushGateway.class);
        environment.setActiveProfiles("prod");
        assertThat(NotificationApplicationConfiguration.choosePushGateway(environment, mapper, "fake", untouched()))
                .isInstanceOf(DisabledPushGateway.class);
        assertThat(NotificationApplicationConfiguration.choosePushGateway(environment, mapper, "none", untouched()))
                .isInstanceOf(DisabledPushGateway.class);
    }

    // 不是 getui 时连凭据都不看：空着也不影响启动。
    private static Supplier<GetuiPushGateway.Settings> untouched() {
        return () -> {
            throw new AssertionError("getui settings must not be read for other providers");
        };
    }
}
