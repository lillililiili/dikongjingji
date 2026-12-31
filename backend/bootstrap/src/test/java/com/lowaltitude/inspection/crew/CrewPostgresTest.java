package com.lowaltitude.inspection.crew;

import static com.lowaltitude.inspection.crew.CrewFixture.isolated;
import static com.lowaltitude.inspection.crew.CrewModel.*;
import static org.assertj.core.api.Assertions.*;

import java.util.UUID;

import com.lowaltitude.inspection.content.application.ContentNotFoundException;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

@EnabledIfEnvironmentVariable(named="INSPECTION_E2E_JDBC_URL",
        matches="jdbc:postgresql://127\\.0\\.0\\.1:15438/inspection_e2e_[a-z0-9_]+")
class CrewPostgresTest {
    @Test
    void isolatedByOwnerAndOrganizationAndNeverShowsWorkIdentityToCustomer() {
        isolated(f -> {
            var member=f.page(f.customer).item().pilot();
            assertThat(member.name()).isEqualTo("原飞手公开昵称");
            assertThat(member.id()).isNull();
            assertThat(member.realName()).isNull();
            assertThat(member.license()).isNull();
            assertThat(f.page(f.work).item().scope()).isEmpty();
            assertThat(f.page(f.provider).choices()).hasSize(2);
            assertThat(f.page(f.provider).item().pilot().realName()).isEqualTo("原飞手");
            var stranger=new Actor(UUID.randomUUID(),Role.CUSTOMER,null);
            assertThat(f.page(stranger).items()).isEmpty();
            var wrongOrg=new Actor(f.provider.account(),Role.PROVIDER,UUID.randomUUID());
            assertThat(f.page(wrongOrg).item()).isNull();
            assertThatThrownBy(()->f.act(wrongOrg,f.root,1,"confirm")).isInstanceOf(ContentNotFoundException.class);
            assertThatThrownBy(()->f.act(f.customer,f.root,1,"confirm")).hasMessage("CREW_STATE");
            assertThatThrownBy(()->f.act(f.provider,f.root,1,"propose")).hasMessage("CREW_STATE");
            f.db.update("UPDATE circle_profile SET public_confirmed=false");
            assertThat(f.page(f.customer).item().pilot().userId()).isNull();
            assertThat(f.page(f.customer).item().pilot().name()).isEqualTo("本机构飞手");
        });
    }

    @Test
    void activePilotMovingToAnotherProviderLosesOldAssignmentsAndNewNotices() {
        isolated(f -> {
            f.act(f.provider,f.root,1,"confirm");
            assertThat(f.page(f.work).item().canCoordinate()).isTrue();
            int notices=f.count("circle_notice");
            UUID other=UUID.randomUUID();
            UUID pilot=f.work.account();
            f.db.update("""
                    INSERT INTO identity_organization(id,organization_code,organization_name,organization_type,qualification_reviewed_at)
                    VALUES (?,?,'新服务商','PROVIDER',now())
                    """,other,other.toString());
            f.db.update("""
                    INSERT INTO identity_business_identity(organization_id,kind,status,last_action)
                    VALUES(?,'SERVICE_PROVIDER','ACTIVE','MIGRATE')
                    """,other);
            f.db.update("UPDATE identity_user SET default_organization_id=? WHERE id=?",other,pilot);
            f.db.update("UPDATE identity_user_role SET organization_id=? WHERE user_id=?",other,pilot);
            f.db.update("UPDATE identity_provider_pilot SET organization_id=? WHERE user_id=?",other,pilot);
            f.db.update("UPDATE identity_organization_member SET organization_id=? WHERE user_id=?",other,pilot);
            assertThat(f.db.queryForObject("SELECT "+CrewEligibility.eligible("?","?"),Boolean.class,pilot,other)).isTrue();
            assertThat(f.reader.read(f.work,null,null,1,10,false).total()).isZero();
            assertThat(f.page(f.work).item()).isNull();
            assertThat(f.row(f.work,f.root)).isNull();
            assertThatThrownBy(()->f.act(f.work,f.root,2,"unavailable")).isInstanceOf(ContentNotFoundException.class);
            f.act(f.provider,f.root,2,"review");
            assertThat(f.count("circle_notice")).isEqualTo(notices);
            assertThat(f.page(f.customer).item().status()).isEqualTo("REVIEW");
        });
    }

    @Test
    void providerReviewCustomerRefusalAndPilotCoordinationPreserveCurrentLead() {
        isolated(f -> {
            f.notices.created(f.demand);
            assertThat(f.count("circle_notice")).isEqualTo(1);
            assertThatThrownBy(()->f.tasks.requireConfirmed(f.demand,f.org)).isInstanceOf(RuntimeException.class);
            f.act(f.provider,f.root,1,"review");
            f.act(f.provider,f.root,2,"propose");
            assertThat(f.page(f.customer).pendingCount()).isEqualTo(1);
            assertThat(f.page(f.customer).item().canRespond()).isTrue();
            assertThatThrownBy(()->f.act(f.provider,f.root,3,"confirm")).hasMessage("CREW_STATE");
            f.act(f.customer,f.root,3,"reject");
            assertThat(f.page(f.customer).item().status()).isEqualTo("REVIEW");
            assertThat(f.page(f.provider).item().pilot().id()).isEqualTo(f.work.account());
            f.act(f.provider,f.root,4,"confirm");
            f.tasks.requireConfirmed(f.demand,f.org);
            assertThat(f.page(f.work).item().canCoordinate()).isTrue();
            f.act(f.work,f.root,5,"unavailable");
            assertThat(f.page(f.customer).item().status()).isEqualTo("REVIEW");
            assertThat(f.page(f.provider).pendingCount()).isEqualTo(1);
            assertThat(f.page(f.provider).item().history()).hasSize(5);
            assertThat(f.count("notification_message")).isEqualTo(5);
        });
    }

    @Test
    void invalidCandidateReturnsToReviewAndReplaysDoNotDuplicateEventsOrNotifications() {
        isolated(f -> {
            f.act(f.provider,f.root,1,"confirm");
            f.act(f.provider,f.root,2,"propose");
            f.db.update("UPDATE identity_provider_pilot SET license_valid_until=current_date-1 WHERE user_id=?",f.candidate);
            var key=UUID.randomUUID();
            var cmd=new Command(f.root,3,"accept",null,null,null);
            assertThat(f.service.change(f.customer,key,cmd).expired()).isTrue();
            assertThat(f.service.change(f.customer,key,cmd).expired()).isTrue();
            assertThat(f.page(f.customer).item().status()).isEqualTo("REVIEW");
            assertThat(f.page(f.customer).pendingCount()).isZero();
            assertThat(f.page(f.provider).choices()).hasSize(1);
            assertThatThrownBy(()->f.service.change(f.customer,key,new Command(f.root,3,"reject",null,null,null)))
                    .hasMessage("CREW_KEY_CONFLICT");
            assertThatThrownBy(()->f.act(f.provider,f.root,3,"propose")).hasMessage("CREW_CHANGED");
            assertThatThrownBy(()->f.act(f.provider,f.root,4,"propose")).hasMessage("CREW_PILOT_INVALID");
            assertThat(f.count("demand_crew_event")).isEqualTo(3);
            assertThat(f.count("notification_message")).isEqualTo(3);
        });
    }

    @Test
    void inspectionChangesOnlySelectedVisitAndCancelBlocksFurtherWork() {
        isolated(f -> {
            f.act(f.provider,f.root,1,"confirm");
            UUID reservation=UUID.randomUUID(),order=UUID.randomUUID(),first=UUID.randomUUID(),second=UUID.randomUUID();
            f.db.update("UPDATE demand SET status='CHOSEN',type='INSPECTION'");
            f.db.update("INSERT INTO demand_inspection_booking(demand_id,reservation_id,provider_id) VALUES(?,?,?)",
                    f.demand,reservation,f.org);
            f.db.update("INSERT INTO inspection_reservation(id,status) VALUES(?,'PLAN_PUBLISHED')",reservation);
            f.db.update("""
                    INSERT INTO inspection_service_order(id,reservation_id,status,pilot_dispatch_eligible,provider_id)
                    VALUES(?,?,'ARRANGING',true,?)
                    """,order,reservation,f.org);
            for (var visit : new UUID[]{first,second}) {
                f.db.update("""
                        INSERT INTO inspection_service_visit(id,service_order_id,visit_no,status,version)
                        VALUES(?,?,?,'SCHEDULED',1)
                        """,visit,order,first.equals(visit) ? 1 : 2);
                f.tasks.assignVisit(order,visit,f.provider.account());
            }
            var visits=f.reader.read(f.provider,new Query(null,null,reservation,null),null,1,20,false);
            assertThat(visits.items()).hasSize(3);
            var one=visits.items().stream().filter(r->first.equals(r.taskId())).findFirst().orElseThrow();
            f.act(f.provider,one.id(),1,"propose");
            f.act(f.customer,one.id(),2,"accept");
            assertThat(f.db.queryForList("SELECT pilot_id FROM inspection_service_visit ORDER BY visit_no",UUID.class))
                    .containsExactly(f.candidate,f.work.account());
            assertThat(f.count("inspection_pilot_history")).isEqualTo(3);
            f.db.update("UPDATE inspection_service_order SET status='CANCELLED'");
            assertThatThrownBy(()->f.act(f.provider,one.id(),3,"review")).hasMessage("CREW_STATE");
            assertThatThrownBy(()->f.act(f.provider,f.root,2,"review")).hasMessage("CREW_STATE");
            assertThat(f.page(f.provider).items()).allMatch(Arrangement::closed);
        });
    }

    @Test
    void conflictingTaskAndInvalidTeamLeavePeopleAndHistoryUntouched() {
        isolated(f -> {
            assertThatThrownBy(()->f.service.change(f.provider,UUID.randomUUID(),
                    new Command(f.root,1,"confirm",null,"请访问 https://example.org",null))).hasMessage("CREW_CONTACT");
            f.act(f.provider,f.root,1,"confirm");
            UUID flight=f.flight(f.flightOrder());
            var row=f.reader.read(f.provider,new Query(null,null,null,flight),null,1,10,false).item();
            f.act(f.provider,row.id(),1,"propose");
            f.db.update("UPDATE service_order_flight_task SET pilot_id=? WHERE id=?",f.candidate,flight);
            assertThatThrownBy(()->f.act(f.customer,row.id(),2,"accept")).isInstanceOf(RuntimeException.class);
            assertThat(f.row(f.provider,row.id()).pilot().id()).isEqualTo(f.work.account());
            assertThat(f.row(f.provider,row.id()).status()).isEqualTo("CHANGE");
            assertThat(f.count("service_order_flight_event")).isZero();
            assertThat(f.count("demand_crew_event")).isEqualTo(2);
            assertThat(f.count("notification_message")).isEqualTo(2);
        });
    }

    @Test
    void oneFlightMayChangeWhileAnotherIsAlreadyRunningAndNeitherReturnsToHall() {
        isolated(f -> {
            f.act(f.provider,f.root,1,"confirm");
            UUID order=f.flightOrder();
            UUID first=f.flight(order),second=f.flight(order);
            f.db.update("UPDATE service_order_flight_task SET status='IN_PROGRESS' WHERE id=?",first);
            var all=f.page(f.customer).items();
            assertThat(all).hasSize(3);
            var one=all.stream().filter(r->first.equals(r.taskId())).findFirst().orElseThrow();
            var two=all.stream().filter(r->second.equals(r.taskId())).findFirst().orElseThrow();
            assertThatThrownBy(()->f.act(f.work,one.id(),1,"unavailable")).hasMessage("CREW_STATE");
            f.act(f.work,two.id(),1,"unavailable");
            f.act(f.provider,two.id(),2,"propose");
            assertThat(f.tasks.guard(second).ready()).isFalse();
            assertThat(f.tasks.guard(second).assigned()).isTrue();
            assertThatThrownBy(()->f.tasks.requireStart(second)).isInstanceOf(RuntimeException.class);
            f.act(f.customer,two.id(),3,"accept");
            assertThat(f.tasks.guard(second).ready()).isTrue();
            assertThat(f.row(f.provider,two.id()).pilot().id()).isEqualTo(f.candidate);
            assertThat(f.row(f.provider,one.id()).pilot().id()).isEqualTo(f.work.account());
            assertThat(f.row(f.provider,f.root).pilot().id()).isEqualTo(f.work.account());
            assertThat(f.row(f.work,two.id())).isNull();
            assertThat(f.db.queryForObject("SELECT pilot_id FROM service_order_flight_task WHERE id=?",UUID.class,second))
                    .isEqualTo(f.candidate);
            assertThat(f.count("service_order_flight_event")).isEqualTo(2);
            assertThat(f.count("demand_crew_event")).isEqualTo(4);
        });
    }
}
