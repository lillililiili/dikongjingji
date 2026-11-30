package com.lowaltitude.inspection.opsimport.application;

/**
 * 能导入的几类，按导入顺序（后面的表引用前面的编号）。全部可写入（契约 1.1.0 起；OpsImportKindSpec.writable 保留给以后只预检的类）。
 */
public enum OpsImportKind {
    ORGANIZATIONS("经营主体与操作员", true),
    MERCHANT_ACCOUNTS("商家收款账户", true),
    MALL("商品与供给", true),
    ACTIVITIES("活动与场次", true),
    VENUES("场馆与项目", true),
    SERVICES("巡检和专业服务", true),
    CONTENT("发现内容", true);

    private final String title;
    private final boolean writable;

    OpsImportKind(String title, boolean writable) {
        this.title = title;
        this.writable = writable;
    }

    public String title() {
        return title;
    }

    public boolean writable() {
        return writable;
    }
}
