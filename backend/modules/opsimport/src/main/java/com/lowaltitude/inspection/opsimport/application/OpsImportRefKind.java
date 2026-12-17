package com.lowaltitude.inspection.opsimport.application;

/**
 * 改动记录里的对象类别。tracked 的几类还记在编号对照表里（跨批次，第二次导入同一编号是更新）；
 * 经营主体按 organization_code、操作员按登录名、收款账户和服务商资料按机构本身就能找到，场次、须知、设备、
 * 线上体验项目、正文段落等没有自己的编号，跟着上级对象整份替换，都不进对照表。
 */
public enum OpsImportRefKind {
    ORGANIZATION(false),
    OPERATOR(false),
    MERCHANT_ACCOUNT(false),
    PRODUCT(true),
    SKU(true),
    OFFER(true),
    ACTIVITY(true),
    VENUE(true),
    VENUE_PROJECT(true),
    EXPERIENCE_ITEM(false),
    PROVIDER_PROFILE(false),
    INSPECTION_SERVICE(true),
    PRO_SERVICE(true),
    ARTICLE(true),
    /** 仅用于读取历史导入记录。 */
    TOPIC(true);

    private final boolean tracked;

    OpsImportRefKind(boolean tracked) {
        this.tracked = tracked;
    }

    /** 记在编号对照表里。 */
    public boolean tracked() {
        return tracked;
    }
}
