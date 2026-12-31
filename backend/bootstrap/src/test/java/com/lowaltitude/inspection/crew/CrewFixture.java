package com.lowaltitude.inspection.crew;

import static com.lowaltitude.inspection.crew.CrewModel.*;
import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.UUID;
import java.util.function.Consumer;

import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;
import org.springframework.transaction.support.TransactionTemplate;

/** 仅复制真实表结构，不读取原有数据。每个场景使用独立测试 schema，结束时回滚。 */
final class CrewFixture {
    final JdbcTemplate db;
    final UUID org = UUID.randomUUID();
    final UUID demand = UUID.randomUUID();
    final UUID root = UUID.randomUUID();
    final Actor provider, customer, work;
    final UUID candidate;
    final CrewService service;
    final CrewTasks tasks;
    final CrewReader reader;
    final CrewNotifications notices;

    static void isolated(Consumer<CrewFixture> run) {
        var source = new DriverManagerDataSource(System.getenv("INSPECTION_E2E_JDBC_URL"),
                System.getenv("INSPECTION_E2E_DB_USER"), System.getenv("INSPECTION_E2E_DB_PASSWORD"));
        var db = new JdbcTemplate(source);
        new TransactionTemplate(new DataSourceTransactionManager(source)).executeWithoutResult(tx -> {
            tx.setRollbackOnly();
            assertThat(db.queryForObject("SELECT current_database()", String.class)).startsWith("inspection_e2e_");
            String schema="crew_test_"+UUID.randomUUID().toString().replace("-","");
            db.execute("CREATE SCHEMA "+schema);
            db.execute("SET LOCAL search_path TO "+schema);
            for(String table : List.of("identity_user","identity_organization","identity_business_identity",
                    "identity_provider_pilot","identity_organization_member","identity_role","identity_role_permission",
                    "identity_user_role","identity_permission","notification_message","service_order_flight_task",
                    "service_order_flight_event","inspection_pilot_history","platform_city")) {
                db.execute("CREATE TABLE "+table+" (LIKE public."+table+" INCLUDING ALL)");
            }
            for(String table : List.of("demand_inspection_booking","service_order","inspection_reservation",
                    "inspection_service_order","inspection_service_visit")) {
                db.execute("CREATE TABLE "+table+" AS SELECT * FROM public."+table+" WITH NO DATA");
            }
            db.execute("""
                    CREATE TABLE demand AS SELECT id,account_id,type,city_code,city_name,scope_text,status,
                        quote_deadline,quote_scope,service_order_id FROM public.demand WITH NO DATA
                    """);
            db.execute("ALTER TABLE demand ADD PRIMARY KEY(id)");
            for (String file : List.of("content/V032__circle.sql","content/V033__circle_messages.sql",
                    "content/V034__circle_private.sql","content/V035__circle_links.sql",
                    "content/V036__circle_crew_notice.sql","demand/V009__demand_crew.sql")) {
                new ResourceDatabasePopulator(new ClassPathResource("db/migration/"+file)).execute(source);
            }
            run.accept(new CrewFixture(db));
        });
    }

    private CrewFixture(JdbcTemplate db) {
        this.db=db;
        db.update("""
                INSERT INTO identity_organization(id,organization_code,organization_name,organization_type,qualification_reviewed_at)
                VALUES (?,?,'测试服务商','PROVIDER',now())
                """,org,org.toString());
        db.update("""
                INSERT INTO identity_business_identity(organization_id,kind,status,last_action)
                VALUES(?,'SERVICE_PROVIDER','ACTIVE','MIGRATE')
                """,org);
        db.update("""
                INSERT INTO identity_role(role_code,role_name,scope_type)
                VALUES ('PROVIDER_OPERATOR','服务商','ORGANIZATION'),('PROVIDER_PILOT','飞手','ORGANIZATION')
                """);
        db.update("INSERT INTO identity_permission(permission_code,permission_name) VALUES('inspection.pilot.work','飞手工作')");
        db.update("""
                INSERT INTO identity_role_permission(role_id,permission_id)
                SELECT r.id,p.id FROM identity_role r CROSS JOIN identity_permission p WHERE r.role_code='PROVIDER_PILOT'
                """);
        customer=new Actor(user("需求客户", Role.CUSTOMER),Role.CUSTOMER,null);
        provider=new Actor(user("服务商",Role.PROVIDER),Role.PROVIDER,org);
        work=new Actor(user("原飞手",Role.PILOT),Role.PILOT,null);
        candidate=user("候选人",Role.PILOT);
        db.update("""
                INSERT INTO demand(id,account_id,type,city_code,city_name,scope_text,status,quote_deadline,quote_scope)
                VALUES(?,?,'AERIAL','370100','济南','航拍作业','OPEN',now()+interval '3 days','INVITE')
                """,demand,customer.account());
        db.update("INSERT INTO demand_crew(id,demand_id,provider_id,pilot_id,requested) VALUES(?,?,?,?,2)",
                root,demand,org,work.account());
        tasks=new CrewTasks(db);
        reader=new CrewReader(JdbcClient.create(db));
        notices=new CrewNotifications(db);
        service=new CrewService(db,tasks,notices);
    }

    private UUID user(String name, Role role) {
        UUID id=UUID.randomUUID();
        db.update("""
                INSERT INTO identity_user(id,login_name,display_name,password_hash,default_organization_id)
                VALUES(?,?,?,'!',?)
                """,id,id.toString(),name,org);
        if (role==Role.CUSTOMER) return id;
        db.update("INSERT INTO identity_organization_member(organization_id,user_id) VALUES(?,?)",org,id);
        db.update("INSERT INTO identity_user_role(user_id,role_id,organization_id) SELECT ?,id,? FROM identity_role WHERE role_code=?",
                id,org,role==Role.PROVIDER ? "PROVIDER_OPERATOR":"PROVIDER_PILOT");
        if (role==Role.PILOT) {
            db.update("""
                    INSERT INTO identity_provider_pilot(user_id,organization_id,license_type,license_number_ciphertext,license_valid_until)
                    VALUES(?,?,'测试执照','!',current_date+30)
                    """,id,org);
            db.update("INSERT INTO circle_profile(id,account_id,identity_kind,name,public_confirmed) VALUES(?,?,'PILOT',?,true)",
                    UUID.randomUUID(),id,name+"公开昵称");
        }
        return id;
    }

    Page page(Actor actor) {
        return reader.read(actor,new Query(demand,null,null,null),null,1,20,false);
    }
    Arrangement row(Actor actor,UUID crew) { return reader.read(actor,null,crew,1,1,false).item(); }

    Change act(Actor actor,UUID id,int rev,String action) {
        return service.change(actor,UUID.randomUUID(),new Command(id,rev,action,action.equals("propose")?candidate:null,
                action.equals("confirm")?"摄影协作组":null,"档期有变"));
    }

    int count(String table) { return db.queryForObject("SELECT count(*) FROM "+table,Integer.class); }

    UUID flightOrder() {
        UUID order=UUID.randomUUID();
        db.update("UPDATE demand SET service_order_id=?,status='CHOSEN'",order);
        db.update("INSERT INTO service_order(id,demand_id,status,flight_eligible) VALUES(?,?,'AWAITING_START',true)",order,demand);
        return order;
    }

    UUID flight(UUID order) {
        UUID task=UUID.randomUUID();
        UUID pilot=tasks.assignFlight(order,task,null);
        db.update("""
                INSERT INTO service_order_flight_task(id,order_id,title,planned_start_at,status,pilot_id)
                VALUES(?,?,'航拍',now()+interval '1 day','ASSIGNED',?)
                """,task,order,pilot);
        return task;
    }
}
