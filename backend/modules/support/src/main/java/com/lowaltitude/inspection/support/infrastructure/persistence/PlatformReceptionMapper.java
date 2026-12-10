package com.lowaltitude.inspection.support.infrastructure.persistence;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

import com.lowaltitude.inspection.support.application.PlatformReceptionService.Agent;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Options;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/** Dispatch decisions share a transaction lock across API instances. The DB also supplies the lease clock. */
public interface PlatformReceptionMapper {
    @Select("SELECT 1 FROM (SELECT pg_advisory_xact_lock(738301, 7)) locked")
    int lockDispatch();

    @Select("""
            SELECT EXISTS(SELECT 1 FROM support_reception_agent WHERE operator_id = #{id}
                          AND accepting AND lease_until > clock_timestamp())
            """)
    boolean online(UUID id);

    @Insert("""
            INSERT INTO support_reception_agent(operator_id, display_name, accepting, lease_until)
            VALUES (#{id}, #{name}, #{accepting}, clock_timestamp() + make_interval(secs => #{seconds}))
            ON CONFLICT(operator_id) DO UPDATE SET display_name = EXCLUDED.display_name,
                  accepting = EXCLUDED.accepting, lease_until = EXCLUDED.lease_until
            """)
    int setPresence(@Param("id") UUID id, @Param("name") String name, @Param("accepting") boolean accepting,
                    @Param("seconds") int seconds);

    @Update("""
            UPDATE support_reception_agent SET lease_until = clock_timestamp() + make_interval(secs => #{seconds})
            WHERE operator_id = #{id} AND accepting AND lease_until > clock_timestamp()
            """)
    int renew(@Param("id") UUID id, @Param("seconds") int seconds);

    @Update("UPDATE support_reception_agent SET accepting = false WHERE operator_id = #{id} AND accepting")
    int stop(UUID id);

    @Select("""
            SELECT a.operator_id, a.display_name,
                   (SELECT count(*) FROM support_conversation c WHERE c.reception_state = 'ACTIVE'
                       AND c.reception_owner = a.operator_id) active_count
            FROM support_reception_agent a WHERE a.accepting AND a.lease_until > clock_timestamp()
            ORDER BY active_count, a.last_turn, a.operator_id
            """)
    List<Agent> onlineAgents();

    @Update("""
            UPDATE support_conversation SET reception_state = 'WAITING', reception_owner = NULL,
                waiting_since = last_message_at, reception_version = reception_version + 1
            WHERE id = #{id} AND counterpart_kind = 'PLATFORM'
                AND (reception_state IS NULL OR reception_state = 'ENDED')
            """)
    int enqueue(UUID id);

    @Update("""
            UPDATE support_conversation SET waiting_since = last_message_at WHERE id = #{id}
                AND reception_state = 'ACTIVE' AND waiting_since IS NULL
            """)
    int startWaiting(UUID id);

    @Insert("""
            WITH stale AS (
                SELECT c.id, c.reception_owner FROM support_conversation c
                JOIN support_reception_agent a ON a.operator_id = c.reception_owner
                WHERE c.reception_state = 'ACTIVE' AND c.waiting_since IS NOT NULL
                  AND (NOT a.accepting OR a.lease_until <= clock_timestamp())
            ), requeued AS (
                UPDATE support_conversation c SET reception_state = 'WAITING', reception_owner = NULL,
                    counterpart_unread = greatest(counterpart_unread, 1), reception_version = reception_version + 1
                FROM stale s WHERE c.id = s.id RETURNING c.id, s.reception_owner
            )
            INSERT INTO support_reception_event(conversation_id, action, previous_owner)
            SELECT id, 'REQUEUE', reception_owner FROM requeued
            """)
    int requeueUnavailable();

    @Select("""
            SELECT id FROM support_conversation WHERE reception_state = 'WAITING'
            ORDER BY waiting_since, id LIMIT 100
            """)
    List<UUID> waiting();

    @Select("""
            SELECT a.operator_id FROM support_reception_agent a WHERE a.accepting AND a.lease_until > clock_timestamp()
            ORDER BY (SELECT count(*) FROM support_conversation c WHERE c.reception_state = 'ACTIVE'
                          AND c.reception_owner = a.operator_id), a.last_turn, a.operator_id LIMIT 1
            """)
    UUID leastBusy();

    @Update("""
            UPDATE support_reception_agent SET last_turn = nextval('support_reception_turn')
            WHERE operator_id = #{id}
            """)
    int rotate(UUID id);

    @Update("""
            UPDATE support_conversation SET reception_owner = #{owner}, reception_state = 'ACTIVE',
                counterpart_unread = CASE WHEN waiting_since IS NOT NULL THEN greatest(counterpart_unread, 1)
                                          ELSE counterpart_unread END,
                reception_version = reception_version + 1 WHERE id = #{id} AND counterpart_kind = 'PLATFORM'
            """)
    int assign(@Param("id") UUID id, @Param("owner") UUID owner);

    @Update("""
            UPDATE support_conversation SET reception_state = 'ENDED', waiting_since = NULL, counterpart_unread = 0,
                    reception_version = reception_version + 1 WHERE id = #{id} AND reception_state = 'ACTIVE'
            """)
    int finish(UUID id);

    @Select(value = """
            INSERT INTO support_message (
                conversation_id, seq, sender_side, sender_id, kind, system_event, text_body,
                idempotency_key, request_hash, created_at
            ) VALUES (
                #{id}, #{seq}, 'COUNTERPART', #{operator}, 'TEXT', 'RECEPTION_ENDED', #{text},
                gen_random_uuid(), encode(sha256(convert_to(#{text}, 'UTF8')), 'hex'), #{at}
            ) RETURNING id
            """, affectData = true)
    @Options(flushCache = Options.FlushCachePolicy.TRUE)
    UUID insertEndMessage(@Param("id") UUID id, @Param("seq") int seq, @Param("operator") UUID operator,
                          @Param("text") String text, @Param("at") OffsetDateTime at);

    @Insert("""
            INSERT INTO support_reception_event(conversation_id, action, actor_id, previous_owner, new_owner)
            VALUES (#{id}, #{action}, #{actor}, #{previous}, #{owner})
            """)
    int audit(@Param("id") UUID id, @Param("action") String action, @Param("actor") UUID actor,
              @Param("previous") UUID previous, @Param("owner") UUID owner);
}
