package com.lowaltitude.inspection.application.serviceflow;

/**
 * 发布交付时 KML 的点位数和填写的塔数不一致（F16）。单独成一个错误，工作台能告诉操作员是哪一栏、两个数各是多少；
 * 其他文件问题仍是 {@code DeliveryFilesInvalidException}。
 */
public final class DeliveryPointCountMismatchException extends PlanFlowException {

    private final int towerCount;
    private final Integer pointCount;

    DeliveryPointCountMismatchException(int towerCount, Integer pointCount) {
        super(PlanFlowError.DELIVERY_POINT_COUNT_MISMATCH);
        this.towerCount = towerCount;
        this.pointCount = pointCount;
    }

    public int towerCount() {
        return towerCount;
    }

    /** 没填点位数时为 null。 */
    public Integer pointCount() {
        return pointCount;
    }
}
