-- 仅开发环境：由 @Profile("dev") 的 mallDevelopmentDataFlyway 加载，不在 db/migration 下，生产不会执行。
-- 内容取自 2026-11-14 修订版原型的商城列表和商品详情，商家、商品、价格都是示例，不是真实在售商品。

INSERT INTO identity_organization (id, organization_code, organization_name, organization_type)
VALUES
    ('c1000000-0000-4000-8000-000000000001', 'DEV-MALL-ROBOT-MAKER', '示例机器人商家', 'PROVIDER'),
    ('c1000000-0000-4000-8000-000000000002', 'DEV-MALL-EDU-AGENT', '示例教育装备代理', 'PROVIDER'),
    ('c1000000-0000-4000-8000-000000000003', 'DEV-MALL-MAKER-STORE', '示例科创器材店', 'PROVIDER'),
    ('c1000000-0000-4000-8000-000000000004', 'DEV-MALL-DRONE-MAKER', '示例无人机厂家', 'PROVIDER'),
    ('c1000000-0000-4000-8000-000000000005', 'DEV-MALL-INDUSTRY-AGENT', '示例行业装备代理', 'PROVIDER'),
    ('c1000000-0000-4000-8000-000000000006', 'DEV-MALL-RENTAL', '示例设备租赁商', 'PROVIDER')
ON CONFLICT (id) DO UPDATE
SET organization_code = EXCLUDED.organization_code,
    organization_name = EXCLUDED.organization_name,
    organization_type = EXCLUDED.organization_type,
    updated_at = now();

INSERT INTO mall_product (id, category, name, summary, sale_mode, experience_badge, sort_order, status)
VALUES
    ('c2000000-0000-4000-8000-000000000101', 'ROBOT', '编程机器人探索套装', '图形化编程入门，适合 8 岁以上', 'BUY', 'ONLINE_EXPERIENCE', 10, 'PUBLISHED'),
    ('c2000000-0000-4000-8000-000000000102', 'ROBOT', '桌面六轴机械臂 教学版', '桌面级六轴，配套分拣教学案例', 'BUY', 'ONLINE_EXPERIENCE', 15, 'PUBLISHED'),
    ('c2000000-0000-4000-8000-000000000201', 'DRONE', '编程教学无人机 入门套装', '可编程，含教学课件', 'BUY', 'ONLINE_EXPERIENCE', 150, 'PUBLISHED'),
    ('c2000000-0000-4000-8000-000000000202', 'DRONE', '4K 航拍无人机 标准版', '便携机身，4K 视频', 'BUY', 'VENUE_DISPLAY', 160, 'PUBLISHED'),
    ('c2000000-0000-4000-8000-000000000203', 'DRONE', '行业测绘无人机', '定制配置 · 含培训 · 厂家直营', 'INQUIRY', NULL, 170, 'PUBLISHED'),
    ('c2000000-0000-4000-8000-000000000301', 'PARTS', '智能飞行电池 适配教学机', '适配编程教学无人机', 'BUY', NULL, 165, 'PUBLISHED'),
    ('c2000000-0000-4000-8000-000000000302', 'PARTS', '机器人避障训练场地套件', '机器人避障闯关同款场地', 'BUY', NULL, 25, 'PUBLISHED'),
    ('c2000000-0000-4000-8000-000000000303', 'PARTS', '无人机配件套装', '桨叶、保护罩、充电管家', 'BUY', NULL, 175, 'PUBLISHED'),
    ('c2000000-0000-4000-8000-000000000401', 'RENTAL', '四足智能巡检机器狗', '园区巡逻与激光雷达导航巡检演示', 'RENT', 'VENUE_DISPLAY', 20, 'PUBLISHED'),
    ('c2000000-0000-4000-8000-000000000402', 'RENTAL', '4K 航拍无人机 含飞手', '按天租，含一名飞手', 'RENT', NULL, 180, 'PUBLISHED'),
    ('c2000000-0000-4000-8000-000000000403', 'RENTAL', '行业测绘无人机 RTK 版', '按天租，含 RTK 模块', 'RENT', NULL, 190, 'PUBLISHED'),
    ('c2000000-0000-4000-8000-000000000404', 'RENTAL', '户外机器人与飞控实训场地 半天', '东营户外机器人与飞控实训营地', 'RENT', NULL, 195, 'PUBLISHED'),
    -- 只在济南有供给：东营的列表和详情都不应返回。
    ('c2000000-0000-4000-8000-000000000901', 'ROBOT', '仅济南在售的示例机器人', NULL, 'BUY', NULL, 200, 'PUBLISHED'),
    -- 已下架：任何城市都不应返回。
    ('c2000000-0000-4000-8000-000000000902', 'DRONE', '已下架的示例无人机', NULL, 'BUY', NULL, 210, 'OFFLINE')
ON CONFLICT (id) DO UPDATE
SET category = EXCLUDED.category,
    name = EXCLUDED.name,
    summary = EXCLUDED.summary,
    sale_mode = EXCLUDED.sale_mode,
    experience_badge = EXCLUDED.experience_badge,
    sort_order = EXCLUDED.sort_order,
    status = EXCLUDED.status,
    updated_at = now();

-- 每个商品一个规格（规格多选留到“规格与配送”那一步）。规格编号 = 商品编号把 c2 换成 c3。
-- 规格名照原型：PdSku / Checkout 的编程机器人和 PdDroneEdu 的教学无人机是“标准套装（1 台 + 数字课程）”，
-- PdInquiryFull 的行业测绘无人机写的是配置“测绘版 · RTK · 五镜头倾斜相机”，其余仍是“标准版”。
INSERT INTO mall_sku (id, product_id, name, sort_order)
SELECT replace(id::text, 'c2000000', 'c3000000')::uuid, id,
       CASE id::text
           WHEN 'c2000000-0000-4000-8000-000000000101' THEN '标准套装（1 台 + 数字课程）'
           WHEN 'c2000000-0000-4000-8000-000000000201' THEN '标准套装（1 台 + 数字课程）'
           WHEN 'c2000000-0000-4000-8000-000000000203' THEN '测绘版 · RTK · 五镜头倾斜相机'
           ELSE '标准版'
       END,
       10
FROM mall_product
WHERE id::text LIKE 'c2000000-%'
ON CONFLICT (id) DO UPDATE
SET product_id = EXCLUDED.product_id,
    name = EXCLUDED.name,
    sort_order = EXCLUDED.sort_order,
    updated_at = now();

INSERT INTO mall_offer (
    id, sku_id, merchant_id, merchant_kind, city_code, price_amount_minor, price_unit,
    delivery_note, shipping_note, fulfilled_from, express_available, pickup_point
)
SELECT md5('dev-mall-offer:' || seed.product || ':' || seed.merchant)::uuid,
       ('c3000000-0000-4000-8000-000000000' || seed.product)::uuid,
       ('c1000000-0000-4000-8000-00000000000' || seed.merchant)::uuid,
       seed.kind, seed.city, seed.amount, seed.unit, seed.delivery, seed.shipping, seed.fulfilled,
       -- 本地门店只能到店自提；示例机器人商家的东营仓两种都行（原型 Checkout 的写法）。
       seed.kind <> 'LOCAL_STORE' OR seed.unit <> 'ITEM',
       CASE
           WHEN seed.kind = 'LOCAL_STORE' AND seed.unit = 'ITEM' THEN '示例科创器材店 东营门店（示例路 18 号）'
           WHEN seed.product = '101' AND seed.merchant = '1' THEN '东营智享智能机器人体验馆 自提点（示例路 66 号）'
       END
FROM (
    VALUES
        ('101', '1', 'FACTORY_DIRECT', '370500', 129900::bigint, 'ITEM', '东营现货 · 48 小时发货 · 一年保修', '东营可买 · 包邮 · 48 小时内发货', '示例机器人商家 东营仓'),
        ('101', '2', 'AUTHORIZED_DEALER', '370500', 135000, 'ITEM', '交期 7 天 · 含 2 课时教学', '东营可买 · 包邮 · 交期 7 天', '示例教育装备代理 合作仓'),
        ('101', '3', 'LOCAL_STORE', '370500', 138000, 'ITEM', '到店自提 · 门店 15 天无理由', '东营可买 · 无运费 · 门店自提', '示例科创器材店 东营门店'),
        ('102', '1', 'FACTORY_DIRECT', NULL, 980000, 'ITEM', '全国发货 · 交期 10 天', '全国可买 · 包邮 · 交期 10 天', '示例机器人商家 总仓'),
        ('102', '2', 'AUTHORIZED_DEALER', '370500', 1020000, 'ITEM', '含上门安装调试', '东营可买 · 包邮 · 交期 7 天', '示例教育装备代理 合作仓'),
        ('201', '4', 'FACTORY_DIRECT', NULL, 89900, 'ITEM', '全国发货 · 48 小时发货', '全国可买 · 包邮 · 48 小时内发货', '示例无人机厂家 总仓'),
        ('201', '2', 'AUTHORIZED_DEALER', '370500', 92000, 'ITEM', '含 2 课时教学', '东营可买 · 包邮 · 交期 5 天', '示例教育装备代理 合作仓'),
        ('201', '3', 'LOCAL_STORE', '370500', 95000, 'ITEM', '到店自提', '东营可买 · 无运费 · 门店自提', '示例科创器材店 东营门店'),
        ('202', '4', 'FACTORY_DIRECT', NULL, 499900, 'ITEM', '全国发货 · 一年保修', '全国可买 · 包邮 · 48 小时内发货', '示例无人机厂家 总仓'),
        ('202', '3', 'LOCAL_STORE', '370500', 519900, 'ITEM', '到店自提 · 可现场试飞讲解', '东营可买 · 无运费 · 门店自提', '示例科创器材店 东营门店'),
        ('203', '4', 'FACTORY_DIRECT', NULL, NULL, 'ITEM', '按配置报价 · 含 2 名飞手培训', '东营可交付 · 交期以报价为准', '示例无人机厂家'),
        ('203', '5', 'AUTHORIZED_DEALER', '370500', NULL, 'ITEM', '按项目报价', '东营可交付 · 交期以报价为准', '示例行业装备代理'),
        ('301', '4', 'FACTORY_DIRECT', NULL, 32900, 'ITEM', '全国发货', '全国可买 · 满 99 包邮 · 48 小时内发货', '示例无人机厂家 总仓'),
        ('301', '3', 'LOCAL_STORE', '370500', 32900, 'ITEM', '到店自提', '东营可买 · 无运费 · 门店自提', '示例科创器材店 东营门店'),
        ('302', '1', 'FACTORY_DIRECT', '370500', 46000, 'ITEM', '东营现货', '东营可买 · 包邮 · 48 小时内发货', '示例机器人商家 东营仓'),
        ('303', '4', 'FACTORY_DIRECT', NULL, 38600, 'ITEM', '型号需确认后再下单', '全国可买 · 包邮 · 48 小时内发货', '示例无人机厂家 总仓'),
        ('401', '6', 'LOCAL_STORE', '370500', 38000, 'DAY', '含操作培训 · 需押金', '东营可租 · 送机上门', '示例设备租赁商 东营站'),
        ('402', '6', 'LOCAL_STORE', '370500', 26000, 'DAY', '含一名飞手', '东营可租 · 现场交付', '示例设备租赁商 东营站'),
        ('402', '4', 'FACTORY_DIRECT', '370500', 30000, 'DAY', '厂家飞手 · 含保险', '东营可租 · 现场交付', '示例无人机厂家 东营服务点'),
        ('403', '5', 'AUTHORIZED_DEALER', '370500', 120000, 'DAY', '含 RTK 模块与数据处理软件', '东营可租 · 现场交付', '示例行业装备代理'),
        ('404', '6', 'LOCAL_STORE', '370500', 80000, 'HALF_DAY', '含场地保险', '东营可订 · 到场使用', '东营户外机器人与飞控实训营地'),
        ('901', '1', 'FACTORY_DIRECT', '370100', 99900, 'ITEM', '济南现货', '济南可买', '示例机器人商家 济南仓'),
        ('902', '4', 'FACTORY_DIRECT', NULL, 199900, 'ITEM', NULL, NULL, NULL)
) AS seed(product, merchant, kind, city, amount, unit, delivery, shipping, fulfilled)
ON CONFLICT (id) DO UPDATE
SET sku_id = EXCLUDED.sku_id,
    merchant_id = EXCLUDED.merchant_id,
    merchant_kind = EXCLUDED.merchant_kind,
    city_code = EXCLUDED.city_code,
    price_amount_minor = EXCLUDED.price_amount_minor,
    price_unit = EXCLUDED.price_unit,
    delivery_note = EXCLUDED.delivery_note,
    shipping_note = EXCLUDED.shipping_note,
    fulfilled_from = EXCLUDED.fulfilled_from,
    express_available = EXCLUDED.express_available,
    pickup_point = EXCLUDED.pickup_point,
    updated_at = now();

-- 参数和包装清单照原型 PdFull（101）、PdDroneEdu（201）、PdRental（401）、PdRentalAerial（402）、PdInquiryFull（203）。
-- 101 的编号沿用最早的写法 md5('dev-mall-spec:' || 参数名)，其余商品把商品编号也算进去，避免重名。
INSERT INTO mall_product_spec (id, product_id, label, value, sort_order)
SELECT CASE seed.product
           WHEN '101' THEN md5('dev-mall-spec:' || seed.label)::uuid
           ELSE md5('dev-mall-spec:' || seed.product || ':' || seed.label)::uuid
       END,
       ('c2000000-0000-4000-8000-000000000' || seed.product)::uuid, seed.label, seed.value, seed.sort_order
FROM (
    VALUES
        ('101', '适用年龄', '8 岁以上', 10),
        ('101', '编程方式', '图形化 / Python', 20),
        ('101', '传感器', '超声波、循线、陀螺仪', 30),
        ('101', '续航', '约 90 分钟', 40),
        ('101', '连接', '蓝牙 5.0', 50),
        ('101', '配套课程', '16 课时（数字版）', 60),
        ('201', '适用年龄', '10 岁以上', 10),
        ('201', '编程方式', '图形化 / Python', 20),
        ('201', '起飞重量', '87 g', 30),
        ('201', '续航', '约 13 分钟', 40),
        ('201', '连接', 'Wi-Fi', 50),
        ('201', '配套课程', '12 课时（数字版）', 60),
        ('203', '机型', '行业多旋翼', 10),
        ('203', '定位方式', 'RTK', 20),
        ('203', '相机', '五镜头倾斜相机', 30),
        ('203', '成果类型', '正射影像、三维模型', 40),
        ('203', '适用场景', '地形测绘、园区建模', 50),
        ('203', '培训', '可含飞手培训', 60),
        ('401', '适用场景', '园区夜巡、设备点检', 10),
        ('401', '行走方式', '四足', 20),
        ('401', '感知', '可见光、热成像', 30),
        ('401', '续航', '约 2 小时', 40),
        ('401', '操作方式', '遥控手柄、预设路线', 50),
        ('401', '上手', '交接时现场讲解', 60),
        ('402', '适用场景', '活动记录、工程进度、宣传素材', 10),
        ('402', '相机', '1 英寸 4K/60fps', 20),
        ('402', '续航', '单电约 31 分钟 · 配 3 电', 30),
        ('402', '飞手', '持证飞手随机', 40),
        ('402', '成果交付', '当天拷贝原始素材', 50),
        ('402', '上手', '飞手操作，不需自行飞行', 60)
) AS seed(product, label, value, sort_order)
ON CONFLICT (id) DO UPDATE
SET product_id = EXCLUDED.product_id,
    label = EXCLUDED.label,
    value = EXCLUDED.value,
    sort_order = EXCLUDED.sort_order,
    updated_at = now();

INSERT INTO mall_product_pack_item (id, product_id, name, quantity, sort_order)
SELECT CASE seed.product
           WHEN '101' THEN md5('dev-mall-pack:' || seed.name)::uuid
           ELSE md5('dev-mall-pack:' || seed.product || ':' || seed.name)::uuid
       END,
       ('c2000000-0000-4000-8000-000000000' || seed.product)::uuid, seed.name, seed.quantity, seed.sort_order
FROM (
    VALUES
        ('101', '机器人主机', 1, 10),
        ('101', '充电线', 1, 20),
        ('101', '避障道具', 1, 30),
        ('101', '快速上手指南', 1, 40),
        ('201', '无人机主机', 1, 10),
        ('201', '电池', 2, 20),
        ('201', '充电器', 1, 30),
        ('201', '备用桨叶', 4, 40),
        ('201', '快速上手指南', 1, 50),
        ('203', '飞行器', 1, 10),
        ('203', '遥控器', 1, 20),
        ('203', '智能电池', 2, 30),
        ('203', '充电器', 1, 40),
        ('203', '收纳箱', 1, 50),
        ('203', '快速上手指南', 1, 60),
        ('401', '机器狗主机', 1, 10),
        ('401', '遥控手柄', 1, 20),
        ('401', '电池', 2, 30),
        ('401', '充电器', 1, 40),
        ('401', '运输箱', 1, 50),
        ('401', '使用手册', 1, 60),
        ('402', '航拍无人机', 1, 10),
        ('402', '电池', 3, 20),
        ('402', '充电管家', 1, 30),
        ('402', '遥控器', 1, 40),
        ('402', '运输箱', 1, 50)
) AS seed(product, name, quantity, sort_order)
ON CONFLICT (id) DO UPDATE
SET product_id = EXCLUDED.product_id,
    name = EXCLUDED.name,
    quantity = EXCLUDED.quantity,
    sort_order = EXCLUDED.sort_order,
    updated_at = now();
