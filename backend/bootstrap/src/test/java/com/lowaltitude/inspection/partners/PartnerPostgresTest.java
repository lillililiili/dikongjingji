package com.lowaltitude.inspection.partners;

import static com.lowaltitude.inspection.partners.Partner.*;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import java.time.LocalDate;
import java.util.Base64;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.Consumer;

import com.lowaltitude.inspection.identity.domain.CurrentSubject;
import com.lowaltitude.inspection.identity.domain.IdentityProfile;
import com.lowaltitude.inspection.notification.application.NewNotification;
import com.lowaltitude.inspection.notification.application.NotificationService;
import com.lowaltitude.inspection.notification.application.NotificationTargetType;
import com.lowaltitude.inspection.ops.OpsActors;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.mockito.ArgumentCaptor;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.TestingAuthenticationToken;
import org.springframework.transaction.support.TransactionTemplate;

@EnabledIfEnvironmentVariable(named="INSPECTION_E2E_JDBC_URL",matches="jdbc:postgresql://127\\.0\\.0\\.1:15438/inspection_e2e_[a-z0-9_]+")
class PartnerPostgresTest {
    private static final class Fixture {
        final JdbcTemplate db;
        final NotificationService notices=mock(NotificationService.class);
        final PartnerController api;
        final TestingAuthenticationToken ops;
        final TestingAuthenticationToken owner;
        final TestingAuthenticationToken other;
        final LocalDate today;

        Fixture(JdbcTemplate db) {
            this.db=db;
            var resources=new PartnerResources(db);
            var reader=new PartnerReader(db,Base64.getEncoder().encodeToString(new byte[32]));
            var requests=new PartnerRequests(db,resources,reader,notices);
            var operators=new OpsActors(id -> Optional.of(new IdentityProfile(id,"运营甲",null,null)));
            api=new PartnerController(db,operators,resources,requests,reader,true);
            ops=subject("PLATFORM_OPERATOR");
            owner=subject("CUSTOMER");
            other=subject("CUSTOMER");
            today=db.queryForObject("SELECT (now() AT TIME ZONE 'Asia/Shanghai')::date", LocalDate.class);
        }

        TestingAuthenticationToken subject(String role) {
            UUID id=UUID.randomUUID();
            db.update("INSERT INTO identity_user VALUES (?,'ACTIVE')",id);
            db.update("INSERT INTO identity_user_role(user_id,role_id) values (?,?)",id,role);
            return new TestingAuthenticationToken(new CurrentSubject(id,Set.of(role),null,Set.of(),0),null,"ROLE_"+role);
        }

        Save save(String city, boolean confirmed, LocalDate expires) {
            return new Save(null,0,"联合展会","渠道合作",city,"展会资源","内部授权",expires,"已上架",confirmed);
        }
        Save change(Receipt row,String next) {
            return new Save(row.id(),row.version(),null,null,null,null,null,null,next,false);
        }
        Apply apply(Receipt source,String code) {
            return new Apply(UUID.randomUUID(),"渠道合作",code,"意向人","19900000001","项目组","低空服务方案",true,
                    source==null?null:source.id(),source==null?null:source.version());
        }
    }

    private void scenario(Consumer<Fixture> action) {
        var source=new DriverManagerDataSource(System.getenv("INSPECTION_E2E_JDBC_URL"),
                System.getenv("INSPECTION_E2E_DB_USER"),System.getenv("INSPECTION_E2E_DB_PASSWORD"));
        var db=new JdbcTemplate(source);
        new TransactionTemplate(new DataSourceTransactionManager(source)).executeWithoutResult(tx -> {
            tx.setRollbackOnly();
            assertThat(db.queryForObject("SELECT current_database()",String.class)).startsWith("inspection_e2e_");
            String schema="partner_"+UUID.randomUUID().toString().replace("-","");
            db.execute("CREATE SCHEMA "+schema);
            db.execute("SET LOCAL search_path TO "+schema);
            db.execute("""
                    CREATE TABLE platform_city(city_code text,city_name text,province_name text,city_pinyin text,
                        status text DEFAULT 'ACTIVE',service_status text DEFAULT 'OPEN');
                    INSERT INTO platform_city(city_code,city_name,province_name) VALUES ('370100','济南','山东'),('370500','东营','山东');
                    CREATE TABLE identity_user(id uuid,status text);
                    CREATE TABLE identity_role(id text,role_code text,status text DEFAULT 'ACTIVE',scope_type text DEFAULT 'GLOBAL');
                    INSERT INTO identity_role(id,role_code) VALUES ('CUSTOMER','CUSTOMER'),('PLATFORM_OPERATOR','PLATFORM_OPERATOR');
                    CREATE TABLE identity_user_role(user_id uuid,role_id text,organization_id uuid,valid_from timestamptz DEFAULT now(),
                        valid_until timestamptz)
                    """);
            new ResourceDatabasePopulator(new ClassPathResource("db/migration/identity/V026__partner_center.sql")).execute(source);
            action.accept(new Fixture(db));
        });
    }

    @Test void cityScopeExpiryAuthorizationAndRoleChecks() {
        scenario(f -> {
            assertThatThrownBy(()->f.api.save(f.ops,f.save("ALL",false,f.today))).hasMessage("PARTNER_RESOURCE");
            assertThatThrownBy(()->f.api.save(f.ops,f.save("ALL",true,f.today.minusDays(1)))).hasMessage("PARTNER_RESOURCE");
            var row=f.api.save(f.ops,f.save("370100",true,f.today));
            assertThat(f.api.home("370100").resources()).hasSize(1);
            assertThat(f.api.home("370500").resources()).isEmpty();
            assertThatThrownBy(()->f.api.apply(f.owner,f.apply(row,"370500"))).hasMessage("PARTNER_HIDDEN");
            f.db.update("UPDATE platform_city SET service_status='CLOSED'");
            assertThat(f.api.home("370100").resources()).isEmpty();
            assertThatThrownBy(()->f.api.apply(f.owner,f.apply(row,"370100"))).hasMessage("PARTNER_HIDDEN");
            assertThat(f.api.apply(f.owner,f.apply(null,"370100")).status()).isEqualTo("提交申请");
            f.db.update("UPDATE partner_resource SET expires=current_date-2");
            assertThat(f.api.resources(f.ops).getFirst().status()).isEqualTo("已到期");
            assertThatThrownBy(()->f.api.resources(f.owner)).isInstanceOf(AccessDeniedException.class);
            assertThatThrownBy(()->f.api.mine(f.ops,1,null)).isInstanceOf(AccessDeniedException.class);
            f.db.update("UPDATE identity_role SET status='DISABLED'");
            assertThatThrownBy(()->f.api.resources(f.ops)).isInstanceOf(AccessDeniedException.class);
            assertThatThrownBy(()->f.api.mine(f.owner,1,null)).isInstanceOf(AccessDeniedException.class);
            assertThatThrownBy(()->new PartnerController(null,null,null,null,null,false)
                    .guard(new MockHttpServletResponse())).hasMessage("PARTNER_CLOSED");
        });
    }

    @Test void supplementsHistoryNotificationsAndOperatorOnlyDataSurviveRemoval() {
        scenario(f -> {
            var row=f.api.save(f.ops,f.save("ALL",true,f.today));
            var form=f.apply(row,"370100");
            var item=f.api.apply(f.owner,form);
            assertThat(f.api.apply(f.owner,form)).isEqualTo(item);
            assertThatThrownBy(()->f.api.apply(f.owner,f.apply(row,"370100"))).hasMessage("PARTNER_DUPLICATE");
            var off=f.api.save(f.ops,f.change(row,"已下架"));
            f.api.save(f.ops,f.change(off,"已删除"));
            assertThat(f.api.resources(f.ops)).isEmpty();
            assertThat(f.api.mine(f.other,1,item.id()).items()).isEmpty();
            var supplement=new Supplement(item.id(),2,"补充安排");
            f.api.follow(f.ops,new Follow(item.id(),1,"待补充","请补充说明","内部记录"));
            assertThatThrownBy(()->f.api.supplement(f.other,supplement)).hasMessage("PARTNER_CHANGED");
            f.api.supplement(f.owner,supplement);
            assertThatThrownBy(()->f.api.supplement(f.owner,supplement)).hasMessage("PARTNER_CHANGED");
            f.api.follow(f.ops,new Follow(item.id(),3,"跟进中","已收到",""));
            f.api.follow(f.ops,new Follow(item.id(),4,"初审通过","后续再联系",""));
            assertThatThrownBy(()->f.api.follow(f.ops,new Follow(item.id(),5,"暂不合作","变更",""))).hasMessage("PARTNER_CHANGED");
            Lead mine=f.api.mine(f.owner,1,null).items().getFirst();
            assertThat(mine.source()).isEqualTo("联合展会");
            assertThat(mine.history()).hasSize(5).allMatch(step->step.note()==null && step.actor()==null);
            assertThat(mine.phone()).isEqualTo("199****0001");
            assertThat(f.api.search(f.ops,new Search(form.phone(),"","初审通过",1)).items().getFirst().phone()).isEqualTo(mine.phone());
            assertThat(f.api.detail(f.ops,item.id()).phone()).isEqualTo(form.phone());
            assertThat(f.api.detail(f.ops,item.id()).history().get(3).note()).isEqualTo("内部记录");
            assertThat(f.db.queryForObject("SELECT row_to_json(r)::text FROM partner_request r",String.class))
                    .doesNotContain(form.phone(),form.contact(),form.intro(),form.company());
            assertThat(f.db.queryForList("SELECT role_id FROM identity_user_role",String.class))
                    .containsExactlyInAnyOrder("PLATFORM_OPERATOR","CUSTOMER","CUSTOMER");
            var events=ArgumentCaptor.forClass(NewNotification.class);
            verify(f.notices,times(3)).record(events.capture());
            for (var e:events.getAllValues()) {
                assertThat(e.recipientId()).isEqualTo(((CurrentSubject)f.owner.getPrincipal()).subjectId());
                assertThat(e.targetType()).isEqualTo(NotificationTargetType.PARTNER_REQUEST);
                assertThat(e.targetId()).isEqualTo(item.id());
                assertThat(e.body()).doesNotContain(form.phone(),form.contact(),"内部记录");
            }
        });
    }
}
