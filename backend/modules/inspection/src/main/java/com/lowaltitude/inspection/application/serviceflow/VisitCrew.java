package com.lowaltitude.inspection.application.serviceflow;

import java.util.UUID;

/** 圈内定向安排在订单事务中落到具体批次，开工前再次校验。 */
public interface VisitCrew {
    void assignVisit(UUID orderId, UUID visitId, UUID actorId);
    void requireStart(UUID visitId);
}
