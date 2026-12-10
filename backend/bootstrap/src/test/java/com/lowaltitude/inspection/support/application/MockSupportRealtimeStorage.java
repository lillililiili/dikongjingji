package com.lowaltitude.inspection.support.application;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

import org.springframework.test.context.bean.override.mockito.MockitoBean;

/** Replaces the PG notification connection and ticket repository in application tests without a database. */
@Target(ElementType.TYPE)
@Retention(RetentionPolicy.RUNTIME)
@MockitoBean(types = {SupportConversationListener.class, SupportSocketTickets.class, PlatformReceptionService.class})
public @interface MockSupportRealtimeStorage {}
