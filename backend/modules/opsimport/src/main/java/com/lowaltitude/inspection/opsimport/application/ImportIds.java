package com.lowaltitude.inspection.opsimport.application;

import java.util.Collection;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

/** 编号对照表（跨批次稳定）：同一类同一个编号第二次导入是更新。 */
interface ImportIds {

    /** 这一类这些编号对应的 ID；对照表里没有的给新 ID（写入后记进对照表）。 */
    Map<String, UUID> resolve(OpsImportRefKind kind, Collection<String> references);

    /**
     * 已经在库里的对象：填的是 UUID 文本直接用，否则查这一类编号的对照表；都找不到返回空。
     * 用于“内容中提到”“专题条目”“馆内设备关联商品”这类引用别的类对象的列。
     */
    Optional<UUID> existing(OpsImportRefKind kind, String keyOrId);
}
