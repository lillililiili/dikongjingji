package com.lowaltitude.inspection.content.application;

import java.util.Optional;
import java.util.UUID;

/** 视频评论用到的别的模块，由启动模块接上；本模块不读别的模块的表。 */
public final class ContentPorts {

    private ContentPorts() {
    }

    /** 身份模块：账号的显示名（评论打码后显示）。账号不存在或已停用时为空。 */
    public interface Profiles {

        Optional<String> displayName(UUID accountId);
    }

    /** 在资料写入事务中锁定有效账号，与注销擦除互斥。 */
    public interface ProfileWriter {
        boolean lockActive(UUID accountId);
    }

    /**
     * 客服模块：把举报记成一条“内容有误”的反馈，返回反馈 ID。同一账号带同一个幂等键再记，返回第一次那条。
     * S3-1 起带上被举报的评论和它所在的视频，运营端据此隐藏评论。
     */
    public interface Reports {

        UUID record(UUID accountId, UUID idempotencyKey, String text, UUID commentId, UUID videoId);
    }

    /**
     * 素材存储（1.6.0）：这个地址是不是本平台素材存储里上传出来的视频（video 为 true，MP4）或图片。
     * 用户投稿只收这样的地址，不收外面的链接。
     */
    public interface UploadedMedia {

        boolean isUploaded(String url, boolean video);
    }
}
