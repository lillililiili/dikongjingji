package com.lowaltitude.inspection.content.application;

import static com.lowaltitude.inspection.content.application.CircleIdentityFixture.*;
import static com.lowaltitude.inspection.content.application.CircleLinkController.*;
import static com.lowaltitude.inspection.content.application.CircleLinkController.Action.*;
import static org.assertj.core.api.Assertions.*;

import java.util.List;
import java.util.UUID;
import java.util.function.Consumer;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.lowaltitude.inspection.identity.domain.CurrentSubject;
import com.lowaltitude.inspection.ops.common.OpsException;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.core.Authentication;
import org.springframework.security.oauth2.jwt.Jwt;

@EnabledIfEnvironmentVariable(named = "INSPECTION_E2E_JDBC_URL",
        matches = "jdbc:postgresql://127\\.0\\.0\\.1:15438/inspection_e2e_[a-z0-9_]+")
class CircleLinkPostgresTest {
    private record Session(Authentication auth, String kind, UUID account, UUID sid) {}

    private static Session login(JdbcTemplate db, CurrentSubject subject, boolean pilot) {
        UUID sid = UUID.randomUUID();
        db.update("""
                INSERT INTO identity_login_session(id,user_id,device_name,platform,login_method,signed_in_at,last_active_at)
                VALUES (?,?,'测试设备','H5','PASSWORD',now(),now())
                """, sid, subject.subjectId());
        issueRefresh(db, sid, subject.subjectId(), subject.tokenVersion());
        var jwt = Jwt.withTokenValue("test").header("alg", "RS256").subject(subject.subjectId().toString())
                .claim("subjectId", subject.subjectId().toString()).claim("tokenVersion", subject.tokenVersion())
                .claim("organizationId", subject.organizationId().toString()).claim("sid", sid.toString())
                .claim("roles", List.copyOf(subject.roles())).claim("permissions", List.copyOf(subject.permissions())).build();
        return new Session(auth(jwt), pilot ? "PILOT" : "CUSTOMER", subject.subjectId(), sid);
    }

    private static void issueRefresh(JdbcTemplate db, UUID sid, UUID user, int version) {
        db.update("""
                INSERT INTO identity_refresh_token(id,family_id,user_id,token_hash,token_version,
                                                   issued_at,expires_at,family_expires_at)
                VALUES (?,?,?,?,?,now()-interval '1 day',now()+interval '29 days',now()+interval '89 days')
                """, UUID.randomUUID(), sid, user, UUID.randomUUID().toString().replace("-", "").repeat(2), version);
    }

    private static final class Fixture {
        final JdbcTemplate db;
        final CurrentSubject pilot;
        final CurrentSubject customer;
        final Session p;
        final Session c;
        final CircleIdentity ids;
        final CircleLinkService links;
        final CircleLinkController api;

        Fixture(JdbcTemplate db) {
            this.db = db;
            pilot = account(db, true);
            customer = account(db, false);
            p = login(db, pilot, true);
            c = login(db, customer, false);
            ids = new CircleIdentity(db);
            links = new CircleLinkService(db, true);
            api = new CircleLinkController(ids, links);
        }

        State me(Session s) { return api.me(s.auth, s.kind, null); }
        Result call(Session s, Action action, UUID id) {
            return api.link(s.auth, s.kind, null, new Request(action, null, id));
        }
        Result issue() { return call(p, CODE, null); }
        void accept(Session s, String code) {
            api.link(s.auth, s.kind, null, new Request(ACCEPT, code, null));
        }
        State bind(Session work, Session person) {
            Result issued = call(work, CODE, null);
            accept(person, issued.code());
            call(work, CONFIRM, issued.id());
            return me(work);
        }
        CircleIdentity.Actor resolve(Session s, UUID grant) {
            return links.resolve(s.auth, new CircleIdentity.Actor(s.account, s.kind.equals("PILOT"), false), grant);
        }
    }

    private void scenario(Consumer<Fixture> run) {
        isolated(db -> {
            db.execute("CREATE TABLE identity_refresh_token (LIKE public.identity_refresh_token INCLUDING ALL)");
            new ResourceDatabasePopulator(new ClassPathResource("db/migration/content/V035__circle_links.sql"))
                    .execute(db.getDataSource());
            run.accept(new Fixture(db));
        });
    }

    @Test
    void publishedWorkCardDoesNotAllowInvitationsFromOnesOwnLinkedCustomer() {
        scenario(f -> {
            f.db.execute("CREATE TABLE identity_business_identity (LIKE public.identity_business_identity INCLUDING ALL)");
            f.db.update("UPDATE identity_organization SET qualification_reviewed_at=now() WHERE id=?", f.pilot.organizationId());
            f.db.update("INSERT INTO identity_business_identity(organization_id,kind,status,last_action) VALUES (?,'SERVICE_PROVIDER','ACTIVE','MIGRATE')",
                    f.pilot.organizationId());
            var work = profile(f.db, f.p.account, true);
            var self = profile(f.db, f.c.account, false);
            var actor = f.ids.require(f.c.auth, f.c.kind);
            var client = org.springframework.jdbc.core.simple.JdbcClient.create(f.db);
            assertThat(CircleInvitations.available(client, actor, self, work, false)).isNull();
            f.db.update("UPDATE circle_profile SET public_confirmed=true,name='已公开工作名片' WHERE id=?", work);
            assertThat(CircleInvitations.available(client, actor, self, work, true)).isNotNull();
            var link = f.bind(f.p, f.c);
            assertThat(CircleInvitations.available(client, actor, self, work, false)).isNull();
            assertThat(CircleInvitations.available(client, actor, self, work, true)).isNull();
            f.call(f.c, UNLINK, link.linkId());
            assertThat(CircleInvitations.available(client, actor, self, work, false)).isNotNull();
        });
    }

    @Test
    void bothSidesApproveOnceNoPlainCodeOrCustomerGrant() {
        scenario(f -> {
            UUID profile = profile(f.db, f.c.account, false);
            f.db.update("UPDATE circle_profile SET name='客户公开昵称' WHERE id=?", profile);
            var issued = f.issue();
            assertThat(issued.code()).matches("[1-9][0-9]{5}");
            assertThat(issued.toString()).doesNotContain(issued.code());
            assertThat(f.db.queryForObject("SELECT octet_length(code_hash) FROM circle_link_request", Integer.class)).isEqualTo(32);
            assertThat(f.db.queryForObject("""
                    SELECT expires_at BETWEEN clock_timestamp()+interval '4 minutes' AND clock_timestamp()+interval '5 minutes'
                    FROM circle_link_request
                    """, Boolean.class)).isTrue();
            var state = f.me(f.p);
            assertThat(state.link()).isEqualTo(new Pending(issued.id(), issued.expiresAt(), null));
            assertThat(state.authorized()).isFalse();
            assertThat(new ObjectMapper().findAndRegisterModules().valueToTree(state).toString())
                    .contains("\"isPilot\":true").doesNotContain("\"code\"", "\"grantId\"", "\"customerName\"");
            assertThatThrownBy(() -> f.call(f.p, CONFIRM, issued.id())).hasMessage("CIRCLE_CHANGED");
            f.accept(f.c, issued.code());
            assertThat(f.db.queryForObject("SELECT code_hash IS NULL FROM circle_link_request", Boolean.class)).isTrue();
            assertThatThrownBy(() -> f.accept(f.c, issued.code())).hasMessage("CIRCLE_CODE_INVALID");
            assertThat(f.me(f.p).link().customerName()).isEqualTo("个人用户");
            assertThat(f.me(f.c).link().id()).isEqualTo(issued.id());
            assertThat(f.me(f.c).linked()).isFalse();
            f.db.update("UPDATE circle_profile SET public_confirmed=true WHERE id=?", profile);
            assertThat(f.me(f.p).link().customerName()).isEqualTo("客户公开昵称");
            f.call(f.p, CONFIRM, issued.id());
            var active = f.me(f.p);
            assertThat(active.authorized()).isTrue();
            assertThat(active.customerName()).isEqualTo("客户公开昵称");
            assertThat(active.grantId()).isNotNull().isNotEqualTo(active.linkId());
            assertThat(active.link()).isNull();
            assertThat(f.me(f.c).linkId()).isEqualTo(active.linkId());
            assertThat(f.me(f.c).grantId()).isNull();
            assertThat(f.resolve(f.p, active.grantId())).isEqualTo(new CircleIdentity.Actor(f.c.account, false, false));
            assertThatThrownBy(() -> f.resolve(f.c, active.grantId())).hasMessage("CIRCLE_GRANT_INVALID");
            assertThatThrownBy(() -> f.resolve(f.p, active.linkId())).hasMessage("CIRCLE_GRANT_INVALID");
            assertThatThrownBy(() -> f.call(f.p, CONFIRM, issued.id())).hasMessage("CIRCLE_CHANGED");
            assertThatThrownBy(() -> f.api.me(f.p.auth, "PILOT", active.grantId().toString())).hasMessage("CIRCLE_GRANT_INVALID");
        });
    }

    @Test
    void switchingIsExplicitScopedAndFailsClosedForStaleOrRepeatedHeaders() {
        scenario(f -> {
            var bound = f.bind(f.p, f.c);
            var request = new MockHttpServletRequest();
            var session = new CircleSession(f.ids, f.links, request);
            assertThat(session.require(f.p.auth, "PILOT").accountId()).isEqualTo(f.p.account);
            request.addHeader("X-Circle-Grant", bound.grantId().toString());
            assertThat(session.require(f.p.auth, "PILOT").accountId()).isEqualTo(f.c.account);
            assertThat(f.ids.require(f.p.auth, "PILOT").accountId()).isEqualTo(f.p.account);
            assertThatThrownBy(() -> session.viewer(null, "PILOT")).hasMessage("CIRCLE_GRANT_INVALID");
            assertThatThrownBy(() -> session.viewer(f.c.auth, "CUSTOMER")).hasMessage("CIRCLE_GRANT_INVALID");
            request.addHeader("X-Circle-Grant", bound.grantId().toString());
            assertThatThrownBy(() -> session.viewer(f.p.auth, "PILOT")).hasMessage("CIRCLE_GRANT_INVALID");
            request.removeHeader("X-Circle-Grant");
            request.addHeader("X-Circle-Grant", "invalid");
            assertThatThrownBy(() -> session.viewer(f.p.auth, "PILOT")).hasMessage("CIRCLE_GRANT_INVALID");
            request.removeHeader("X-Circle-Grant");
            request.addHeader("X-Circle-Grant", bound.grantId().toString());
            f.call(f.c, UNLINK, bound.linkId());
            assertThatThrownBy(() -> session.viewer(f.p.auth, "PILOT")).hasMessage("CIRCLE_GRANT_INVALID");
        });
    }

    @Test
    void rejectedExpiredAndRotatedChallengesNeverAuthorize() {
        scenario(f -> {
            var other = login(f.db, f.pilot, true);
            var first = f.issue();
            f.call(f.p, REJECT, first.id());
            assertThatThrownBy(() -> f.accept(f.c, first.code())).hasMessage("CIRCLE_CODE_INVALID");
            var second = f.issue();
            f.accept(f.c, second.code());
            assertThat(f.me(other).link()).isNull();
            assertThatThrownBy(() -> f.call(other, CONFIRM, second.id())).hasMessage("CIRCLE_CHANGED");
            assertThatThrownBy(() -> f.call(other, REJECT, second.id())).hasMessage("CIRCLE_CHANGED");
            f.call(f.c, REJECT, second.id());
            assertThatThrownBy(() -> f.call(f.p, CONFIRM, second.id())).hasMessage("CIRCLE_CHANGED");
            var third = f.issue();
            f.db.update("UPDATE circle_link_request SET expires_at=clock_timestamp()");
            assertThatThrownBy(() -> f.accept(f.c, third.code())).hasMessage("CIRCLE_CODE_INVALID");
            var fourth = f.issue();
            f.accept(f.c, fourth.code());
            var restarted = new CircleLinkController(f.ids, new CircleLinkService(f.db, true));
            assertThat(restarted.me(f.p.auth, f.p.kind, null).link()).isNull();
            assertThatThrownBy(() -> restarted.link(f.p.auth, f.p.kind, null, new Request(CONFIRM, null, fourth.id())))
                    .hasMessage("CIRCLE_CHANGED");
            f.db.update("UPDATE circle_link_request SET expires_at=clock_timestamp()");
            assertThatThrownBy(() -> f.call(f.p, CONFIRM, fourth.id())).hasMessage("CIRCLE_CHANGED");
            assertThat(f.me(f.p).linked()).isFalse();
        });
    }

    @Test
    void bothLoginSessionsAndRolesRemainRequiredAfterConsent() {
        scenario(f -> {
            var link = f.bind(f.p, f.c);
            var other = login(f.db, f.pilot, true);
            assertThat(f.me(other).linked()).isTrue();
            assertThat(f.me(other).grantId()).isNull();
            assertThat(f.me(other).customerName()).isNull();
            assertThatThrownBy(() -> f.resolve(other, link.grantId())).hasMessage("CIRCLE_GRANT_INVALID");
            var refreshed = f.bind(other, f.c);
            assertThat(refreshed.linkId()).isEqualTo(link.linkId());
            assertThat(refreshed.grantId()).isNotEqualTo(link.grantId());
            assertThatThrownBy(() -> f.resolve(f.p, link.grantId())).hasMessage("CIRCLE_GRANT_INVALID");
            assertThatThrownBy(() -> f.resolve(f.p, refreshed.grantId())).hasMessage("CIRCLE_GRANT_INVALID");
            assertThat(f.resolve(other, refreshed.grantId()).accountId()).isEqualTo(f.c.account);
            for (var session : List.of(other, f.c)) {
                f.db.update("UPDATE identity_user SET token_version=1 WHERE id=?", session.account);
                assertThatThrownBy(() -> f.resolve(other, refreshed.grantId())).hasMessage("CIRCLE_GRANT_INVALID");
                f.db.update("UPDATE identity_user SET token_version=0 WHERE id=?", session.account);
                f.db.update("UPDATE identity_login_session SET revoked_at=now(),revoke_reason='SIGNED_OUT' WHERE id=?", session.sid);
                assertThatThrownBy(() -> f.resolve(other, refreshed.grantId())).hasMessage("CIRCLE_GRANT_INVALID");
                f.db.update("UPDATE identity_login_session SET revoked_at=NULL,revoke_reason=NULL WHERE id=?", session.sid);
            }
            f.db.update("UPDATE identity_organization SET listing_suspended=true WHERE id=?", f.pilot.organizationId());
            assertThatThrownBy(() -> f.resolve(other, refreshed.grantId())).hasMessage("CIRCLE_GRANT_INVALID");
            f.db.update("UPDATE identity_organization SET listing_suspended=false WHERE id=?", f.pilot.organizationId());
            f.db.update("DELETE FROM identity_role_permission");
            assertThatThrownBy(() -> f.resolve(other, refreshed.grantId())).hasMessage("CIRCLE_GRANT_INVALID");
            f.call(f.c, UNLINK, refreshed.linkId());
            assertThat(f.me(f.c).linked()).isFalse();
        });
    }

    @Test
    void rotationKeepsGrantButEitherRefreshExpiryWithoutLogoutEndsIt() {
        scenario(f -> {
            var link = f.bind(f.p, f.c);
            for (var session : List.of(f.c, f.p)) {
                f.db.update("""
                        UPDATE identity_refresh_token SET status='ROTATED',rotated_at=now()
                        WHERE family_id=? AND status='ACTIVE'
                        """, session.sid);
                assertThatThrownBy(() -> f.resolve(f.p, link.grantId())).hasMessage("CIRCLE_GRANT_INVALID");
                issueRefresh(f.db, session.sid, session.account, 0);
                assertThat(f.resolve(f.p, link.grantId()).accountId()).isEqualTo(f.c.account);
                f.db.update("UPDATE identity_refresh_token SET expires_at=now() WHERE family_id=? AND status='ACTIVE'",
                        session.sid);
                assertThat(f.me(f.p).grantId()).isNull();
                assertThatThrownBy(() -> f.resolve(f.p, link.grantId())).hasMessage("CIRCLE_GRANT_INVALID");
                f.db.update("""
                        UPDATE identity_refresh_token SET expires_at=now()+interval '1 day'
                        WHERE family_id=? AND status='ACTIVE'
                        """, session.sid);
            }
            var next = f.issue();
            f.accept(f.c, next.code());
            f.db.update("UPDATE identity_refresh_token SET expires_at=now(),family_expires_at=now() WHERE family_id=?",
                    f.c.sid);
            assertThatThrownBy(() -> f.call(f.p, CONFIRM, next.id())).hasMessage("CIRCLE_CHANGED");
            assertThat(f.me(f.p).link()).isNull();
        });
    }

    @Test
    void returningToSameOrganizationAfterDisableRequiresNewConsent() {
        scenario(f -> {
            var link = f.bind(f.p, f.c);
            // 按 PilotAccounts.changeStatus 的停用、启用路径递增版本并撤销原会话。
            f.db.update("UPDATE identity_user SET status='DISABLED',token_version=token_version+1 WHERE id=?", f.p.account);
            f.db.update("UPDATE identity_organization_member SET member_status='DISABLED' WHERE user_id=?", f.p.account);
            f.db.update("UPDATE identity_login_session SET revoked_at=now(),revoke_reason='SIGNED_OUT' WHERE id=?", f.p.sid);
            f.db.update("""
                    UPDATE identity_refresh_token SET status='REVOKED',revoked_at=now(),revoke_reason='ACCOUNT_CHANGED'
                    WHERE family_id=?
                    """, f.p.sid);
            f.db.update("UPDATE identity_user SET status='ACTIVE',token_version=token_version+1 WHERE id=?", f.p.account);
            f.db.update("UPDATE identity_organization_member SET member_status='ACTIVE' WHERE user_id=?", f.p.account);
            var reactivated = new CurrentSubject(f.p.account, f.pilot.roles(), f.pilot.organizationId(),
                    f.pilot.permissions(), 2);
            var back = login(f.db, reactivated, true);
            assertThat(f.me(back).linked()).isTrue();
            assertThat(f.me(back).authorized()).isFalse();
            assertThatThrownBy(() -> f.resolve(f.p, link.grantId())).hasMessage("CIRCLE_GRANT_INVALID");
            assertThatThrownBy(() -> f.resolve(back, link.grantId())).hasMessage("CIRCLE_GRANT_INVALID");
            var renewed = f.bind(back, f.c);
            assertThat(renewed.grantId()).isNotEqualTo(link.grantId());
            assertThat(f.resolve(back, renewed.grantId()).accountId()).isEqualTo(f.c.account);
        });
    }

    @Test
    void linkedPairCannotBeReplacedByAnotherAccountAndEitherCanUnlink() {
        scenario(f -> {
            var link = f.bind(f.p, f.c);
            var outsider = login(f.db, account(f.db, false), false);
            var next = f.issue();
            assertThatThrownBy(() -> f.accept(outsider, next.code())).hasMessage("CIRCLE_CODE_INVALID");
            assertThatThrownBy(() -> f.call(outsider, UNLINK, link.linkId())).hasMessage("CIRCLE_CHANGED");
            f.accept(f.c, next.code());
            f.call(f.c, UNLINK, link.linkId());
            assertThat(f.me(f.p).link()).isNull();
            assertThatThrownBy(() -> f.call(f.p, CONFIRM, next.id())).hasMessage("CIRCLE_CHANGED");
            assertThatThrownBy(() -> f.resolve(f.p, link.grantId())).hasMessage("CIRCLE_GRANT_INVALID");
            var newLink = f.bind(f.p, outsider);
            assertThat(newLink.linkId()).isNotEqualTo(link.linkId());
            assertThatThrownBy(() -> f.call(f.p, UNLINK, link.linkId())).hasMessage("CIRCLE_CHANGED");
            var paused = new CircleLinkService(f.db, false);
            var api = new CircleLinkController(f.ids, paused);
            assertThat(api.me(f.p.auth, f.p.kind, null).grantId()).isNull();
            assertThatThrownBy(() -> paused.resolve(f.p.auth, f.ids.require(f.p.auth, f.p.kind), newLink.grantId()))
                    .hasMessage("CIRCLE_GRANT_INVALID");
            api.link(f.p.auth, f.p.kind, null, new Request(UNLINK, null, newLink.linkId()));
            assertThat(f.me(outsider).linked()).isFalse();
            assertThat(f.db.queryForObject("SELECT count(*) FROM circle_link_event", Integer.class)).isEqualTo(4);
        });
    }

    @Test
    void attemptsBoundByAccountRejectSameUserAndExpiredSessionBeforeConfirmation() {
        scenario(f -> {
            assertThatThrownBy(() -> f.call(f.c, CODE, null)).isInstanceOf(ContentException.class);
            assertThatThrownBy(() -> f.api.me(auth(f.pilot), f.p.kind, null)).hasMessage("CIRCLE_GRANT_INVALID");
            var issue = f.issue();
            assertThatThrownBy(() -> f.accept(login(f.db, f.pilot, false), issue.code())).hasMessage("CIRCLE_CODE_INVALID");
            for (int i = 0; i < 8; i++) {
                assertThatThrownBy(() -> f.accept(f.c, "000000")).hasMessage("CIRCLE_CODE_INVALID");
            }
            var later = login(f.db, f.customer, false);
            assertThatThrownBy(() -> f.accept(later, issue.code())).isInstanceOf(OpsException.class).hasMessage("CIRCLE_FREQUENT");
            f.db.update("UPDATE circle_link_attempt SET created_at=clock_timestamp()-interval '6 minutes'");
            f.accept(later, issue.code());
            f.db.update("UPDATE identity_login_session SET revoked_at=now(),revoke_reason='SIGNED_OUT' WHERE id=?", later.sid);
            assertThatThrownBy(() -> f.call(f.p, CONFIRM, issue.id())).hasMessage("CIRCLE_CHANGED");
            for (int i = 0; i < 5; i++) f.issue();
            assertThatThrownBy(f::issue).hasMessage("CIRCLE_FREQUENT");
            assertThat(f.me(f.p).authorized()).isFalse();
        });
    }
}
