-- 为体验场馆的可预约项目增加选填封面图地址（后台维护项目时上传，App 场馆详情与我的订单/到馆预约展示）。
ALTER TABLE venue_project
    ADD COLUMN cover_url varchar(500);
