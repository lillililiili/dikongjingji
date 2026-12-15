package com.lowaltitude.inspection.demand.application;

/** 只接受当前类型的结构化选择，方案说明里的设备名称不决定作业方式。 */
enum ServiceMethod {
    UAV(DemandType.INSPECTION),
    ROBOT(DemandType.INSPECTION),
    UAV_ROBOT(DemandType.INSPECTION),
    ON_SITE_REPAIR(DemandType.MAINTENANCE),
    MAIL_IN(DemandType.MAINTENANCE),
    REMOTE_GUIDANCE(DemandType.MAINTENANCE),
    REMOTE_SUPPORT(DemandType.TECH_SUPPORT),
    ON_SITE_SUPPORT(DemandType.TECH_SUPPORT),
    HYBRID_SUPPORT(DemandType.TECH_SUPPORT),
    UAV_SURVEY(DemandType.SURVEY),
    GROUND_SURVEY(DemandType.SURVEY),
    HYBRID_SURVEY(DemandType.SURVEY),
    UAV_AERIAL(DemandType.AERIAL);

    private final DemandType type;

    ServiceMethod(DemandType type) {
        this.type = type;
    }

    static String preference(DemandType type, String code) {
        if (code == null) return type == DemandType.AERIAL ? UAV_AERIAL.name() : null;
        if (!matches(type, code)) throw new IllegalArgumentException("serviceMethod");
        return code;
    }

    static boolean allowedQuote(String type, String preferred, String actual) {
        return matches(DemandType.valueOf(type), actual) && (preferred == null || preferred.equals(actual));
    }

    private static boolean matches(DemandType type, String code) {
        for (ServiceMethod method : values()) {
            if (method.type == type && method.name().equals(code)) return true;
        }
        return false;
    }
}
