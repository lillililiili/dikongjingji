package com.lowaltitude.inspection.content.infrastructure.persistence;

import java.util.UUID;

import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

public interface ContentProfileMapper {
    record ProfileRow(String nickname, String bio, String avatarUrl) {}

    @Select("SELECT nickname, bio, avatar_url FROM content_user_profile WHERE account_id = #{id}")
    ProfileRow find(@Param("id") UUID accountId);

    @Insert("""
            INSERT INTO content_user_profile(account_id, nickname, bio, avatar_url)
            VALUES (#{id}, #{nickname}, #{bio}, #{avatar})
            ON CONFLICT (account_id) DO UPDATE
            SET nickname = EXCLUDED.nickname, bio = EXCLUDED.bio,
                avatar_url = CASE WHEN #{remove} THEN NULL
                                  ELSE COALESCE(EXCLUDED.avatar_url, content_user_profile.avatar_url) END,
                updated_at = CURRENT_TIMESTAMP
            """)
    void save(@Param("id") UUID accountId, @Param("nickname") String nickname, @Param("bio") String bio,
              @Param("avatar") String uploadedUrl, @Param("remove") boolean remove);

    @Delete("DELETE FROM content_user_profile WHERE account_id = #{id}")
    void erase(@Param("id") UUID accountId);
}
