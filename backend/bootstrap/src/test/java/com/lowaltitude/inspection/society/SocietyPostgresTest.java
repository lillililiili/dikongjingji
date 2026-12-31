package com.lowaltitude.inspection.society;

import static com.lowaltitude.inspection.society.Society.*;
import static org.assertj.core.api.Assertions.*;

import com.lowaltitude.inspection.ops.common.OpsException;
import com.lowaltitude.inspection.ops.media.OpsMediaStore;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.transaction.support.TransactionTemplate;

@EnabledIfEnvironmentVariable(named = "INSPECTION_E2E_JDBC_URL", matches = ".+")
class SocietyPostgresTest {
    private final UUID actor = UUID.randomUUID();
    private SocietyDirectory directory;
    private SocietyCommands changes;
    private TransactionTemplate transactions;
    private JdbcTemplate jdbc;

    @BeforeEach
    void init() {
        var source = new DriverManagerDataSource(System.getenv("INSPECTION_E2E_JDBC_URL"),
                System.getenv("INSPECTION_E2E_DB_USER"), System.getenv("INSPECTION_E2E_DB_PASSWORD"));
        jdbc = new JdbcTemplate(source);
        assertThat(jdbc.queryForObject("select current_database()", String.class))
                .matches("inspection_e2e(_[a-z0-9_]+)?");
        transactions = new TransactionTemplate(new DataSourceTransactionManager(source));
        directory = new SocietyDirectory(jdbc, new OpsMediaStore.Unavailable());
        changes = new SocietyCommands(jdbc,directory);
    }

    private Command create(boolean published, String city) {
        return new Command(UUID.randomUUID(),null,0,"测试学会","测试简介","学会测试省",city,"","",
                published,null,null,null,null,null,null,null);
    }

    private Command edit(Receipt r, UUID member, boolean visible, boolean consent) {
        return new Command(UUID.randomUUID(),r.id(),r.version(),"测试成员","",null,null,null,"",null,
                member,Kind.PERSON,"","单元测试协会",visible,consent,null);
    }

    private Page search(String q, UUID id, boolean ops) {
        return directory.list(new SocietyDirectory.Filter(q,"学会测试省",null,"990181",null,1,10),id,ops);
    }

    private void city() {
        jdbc.update("""
                insert into platform_city(city_code,city_name,city_pinyin,city_initials,province_code,
                    province_name,province_pinyin,province_initials,service_status)
                values ('990181','学会测试市','ceshi','cs','990000','学会测试省','ceshi','cs','OPEN')
                """);
    }

    @Test
    void publicListRanksCurrentCityAndExcludesDraftsAndInternalFields() {
        transactions.executeWithoutResult(tx -> {
            tx.setRollbackOnly();
            city();
            var draft = changes.execute(actor,Action.SAVE,create(false,""));
            var body = create(true,"");
            var provincial = changes.execute(actor,Action.SAVE,body);
            assertThat(changes.execute(actor,Action.SAVE,body)).isEqualTo(provincial);
            var local = changes.execute(actor,Action.SAVE,create(true,"990181"));
            assertThat(search("",null,true).total()).isEqualTo(3);
            assertThat(search("",null,false).items()).extracting(Profile::id)
                    .containsExactly(local.id(),provincial.id());
            assertThatThrownBy(() -> search("",draft.id(),false)).isInstanceOf(OpsException.class);
            assertThat(search("",local.id(),false).items().getFirst().version()).isNull();
        });
    }

    @Test
    void withdrawalRemovesHitsCountsAndDeepLinksToMember() {
        transactions.executeWithoutResult(tx -> {
            tx.setRollbackOnly();
            city();
            var r = changes.execute(actor,Action.SAVE,create(true,"990181"));
            var first = changes.execute(actor,Action.MEMBER,edit(r,null,true,true));
            var second = changes.execute(actor,Action.MEMBER,edit(first,null,false,false));
            assertThatThrownBy(() -> changes.execute(actor,Action.MEMBER,edit(first,null,true,true)))
                    .isInstanceOf(OpsException.class);
            assertThat(search("测试成员",null,true).items().getFirst().members()).hasSize(2);
            var page = search("单元测试协会",null,false);
            assertThat(page.total()).isOne();
            var match = page.items().getFirst();
            assertThat(match.members()).isEmpty();
            assertThat(match.hit().name()).isEqualTo("测试成员");
            assertThat(match.hit().consent()).isNull();
            assertThat(match.hit().visible()).isNull();
            assertThat(search("",r.id(),false).items().getFirst().members()).containsExactly(match.hit());
            var hidden = changes.execute(actor,Action.MEMBER,edit(second,match.hit().id(),false,false));
            assertThat(search("单元测试协会",null,false).total()).isZero();
            assertThat(search("测试成员",null,false).items()).isEmpty();
            assertThat(search("",r.id(),false).items().getFirst().members()).isEmpty();
            assertThatThrownBy(() -> changes.execute(actor,Action.MEMBER,edit(hidden,match.hit().id(),true,false)))
                    .isInstanceOf(OpsException.class).hasMessage("SOCIETY_CONSENT");
        });
    }
}
