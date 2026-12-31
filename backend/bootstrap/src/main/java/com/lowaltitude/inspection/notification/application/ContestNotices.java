package com.lowaltitude.inspection.notification.application;

import java.time.Instant;
import java.util.UUID;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

@Component
@ConditionalOnProperty(prefix="spring.datasource",name="url")
public class ContestNotices {
    private final AfterCommitNotifications afterCommit;
    public ContestNotices(AfterCommitNotifications afterCommit) { this.afterCommit=afterCommit; }

    public void send(UUID account,UUID entry,int version,String state,String title) {
        if(account==null)return;
        afterCommit.record(new NewNotification(account,NotificationCategory.ACTIVITY_REMINDER,
                "CONTEST_"+state,title,"请在参赛记录中查看详情。",NotificationTargetType.CONTEST_ENTRY,
                entry,null,"contest:"+entry+":"+version+":"+state,Instant.now()));
    }
}
