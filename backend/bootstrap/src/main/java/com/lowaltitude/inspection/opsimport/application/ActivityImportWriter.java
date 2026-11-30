package com.lowaltitude.inspection.opsimport.application;

import java.util.List;

import org.springframework.stereotype.Component;

/**
 * 批量导入 ACTIVITIES 类的写入器：把导入工具装好的记录交给活动模块的导入服务，在导入的事务里写。
 * 占位实现：接好之前导入回 409 OPS_IMPORT_NOT_WRITABLE。
 */
@Component
public class ActivityImportWriter {

    public List<OpsImportPorts.Written> write(ActivityImportRecords.Batch batch, String batchLabel, OpsImportPorts.Actor actor) {
        throw new OpsImportException(OpsImportException.Error.NOT_WRITABLE);
    }
}
