package com.lowaltitude.inspection.content.application;

import static com.lowaltitude.inspection.content.application.CircleIdentityFixture.*;
import static org.assertj.core.api.Assertions.*;

import java.util.List;
import java.util.Set;
import java.util.UUID;

import com.lowaltitude.inspection.identity.domain.CurrentSubject;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.security.oauth2.jwt.Jwt;

@EnabledIfEnvironmentVariable(named = "INSPECTION_E2E_JDBC_URL",
        matches = "jdbc:postgresql://127\\.0\\.0\\.1:15438/inspection_e2e_[a-z0-9_]+")
class CircleIdentityPostgresTest {
    @Test
    void onlyAuthenticatedRoleCanUseItsOwnIdentity() {
        isolated(db -> {
            var ids = new CircleIdentity(db);
            var person = account(db, false);
            var customer = auth(person);
            assertThat(ids.viewer(null, null)).isNull();
            assertThatThrownBy(() -> ids.require(null, "CUSTOMER"))
                    .isInstanceOf(ContentException.class).hasMessage("UNAUTHORIZED");
            assertThatThrownBy(() -> ids.require(customer, "PLATFORM_OPERATOR")).isInstanceOf(IllegalArgumentException.class);
            assertThatThrownBy(() -> ids.require(customer, "PILOT")).isInstanceOf(ContentException.class);
            assertThat(ids.require(customer, null)).isEqualTo(new CircleIdentity.Actor(person.subjectId(), false, false));
            var fake = auth(new CurrentSubject(person.subjectId(), Set.of("PROVIDER_PILOT"), person.organizationId(),
                    Set.of("inspection.pilot.work"), 0));
            assertThatThrownBy(() -> ids.require(fake, "PILOT")).isInstanceOf(ContentException.class);
            db.update("UPDATE identity_user SET status='DISABLED' WHERE id=?", person.subjectId());
            assertThatThrownBy(() -> ids.viewer(customer, null)).isInstanceOf(ContentException.class);
        });
    }

    @Test
    void pilotCannotBorrowOtherOrganizationsAndExpiryOnlyRevokesCertification() {
        isolated(db -> {
            var ids = new CircleIdentity(db);
            var dual = account(db, true);
            var work = auth(dual);
            var wrong = auth(new CurrentSubject(dual.subjectId(), dual.roles(), UUID.randomUUID(), dual.permissions(), 0));
            assertThatThrownBy(() -> ids.require(wrong, "PILOT")).isInstanceOf(ContentException.class);
            assertThat(ids.require(work, "PILOT")).isEqualTo(new CircleIdentity.Actor(dual.subjectId(), true, true));
            assertThat(ids.require(work, "CUSTOMER")).isEqualTo(new CircleIdentity.Actor(dual.subjectId(), false, false));
            db.update("UPDATE identity_provider_pilot SET license_valid_until=license_valid_until-1");
            assertThat(ids.require(work, "PILOT").certified()).isFalse();
            db.update("UPDATE identity_organization SET listing_suspended=true");
            assertThatThrownBy(() -> ids.require(work, "PILOT")).isInstanceOf(ContentException.class);
            db.update("UPDATE identity_organization SET listing_suspended=false");
            db.update("UPDATE identity_organization_member SET removed_at=now()");
            assertThatThrownBy(() -> ids.require(work, "PILOT")).isInstanceOf(ContentException.class);
            assertThat(ids.require(work, "CUSTOMER").pilot()).isFalse();
        });
    }

    @Test
    void loginSessionAndTokenVersionAreRechecked() {
        isolated(db -> {
            var ids = new CircleIdentity(db);
            var account = account(db, false);
            UUID session = UUID.randomUUID();
            db.update("""
                    INSERT INTO identity_login_session(id,user_id,device_name,platform,login_method,signed_in_at,last_active_at)
                    VALUES (?,?,'测试设备','H5','PASSWORD',now(),now())
                    """, session, account.subjectId());
            var jwt = auth(Jwt.withTokenValue("test").header("alg", "RS256")
                    .subject(account.subjectId().toString()).claim("subjectId", account.subjectId().toString())
                    .claim("roles", List.of("CUSTOMER")).claim("permissions", List.of())
                    .claim("sid", session.toString()).claim("tokenVersion", 0).build());
            assertThat(ids.require(jwt, "CUSTOMER").accountId()).isEqualTo(account.subjectId());
            db.update("UPDATE identity_login_session SET revoked_at=now(),revoke_reason='SIGNED_OUT'");
            assertThatThrownBy(() -> ids.require(jwt, null)).isInstanceOf(ContentException.class);
            db.update("UPDATE identity_user SET token_version=token_version+1");
            assertThatThrownBy(() -> ids.require(auth(account), null)).isInstanceOf(ContentException.class);
        });
    }
}
