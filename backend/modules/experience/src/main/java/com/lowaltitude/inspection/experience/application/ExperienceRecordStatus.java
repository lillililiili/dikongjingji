package com.lowaltitude.inspection.experience.application;

/** 体验记录（试用和试听）的状态：ACTIVE 试用中 / ENDED 用户主动结束 / EXPIRED 到期（按时间算，不落库）。 */
public enum ExperienceRecordStatus {
    ACTIVE,
    ENDED,
    EXPIRED
}
