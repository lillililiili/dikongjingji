# 11｜现有项目映射（T02）

## 1. 结论

当前仓库已经落地移动端工程、公共 App 壳、M01、M02 及开发 Fixture，不再是空仓库。T02 以现有实现为基线，只校准模块边界和契约映射，不修改页面实现。

```text
apps/mobile/                 # 已存在：uni-app + Vue 3 + TypeScript + Pinia
backend/                     # T09 已建立：Java 21、Maven、巡检模块与 Flyway 迁移
backend/compose.yml          # T09 已建立：PostgreSQL 16 + PostGIS 3.5 开发环境
contracts/                   # 已存在：巡检目录逻辑 OpenAPI 与开发示例
docs/                        # 已存在：范围、架构、交互、契约和验收规范
```

仓库中还存在服务详情页面及其领域、应用和 Fixture 代码。用户已确认该模块作为既有资产保留并冻结：

- 不属于巡检目录 I1。
- 不继续开发或扩展。
- 不参与 M01/M02、本期 API 或本期完成度验收。
- 后续只有进入 I2 并取得独立授权后才能恢复开发。

## 2. 页面编号与路由

| 页面 | 编号 | 现有路径 | 现有装载点 | T02 结论 |
| --- | --- | --- | --- | --- |
| 公共“服务”Tab | 沿用 INS-M-001 语义 | `/pages/service/index` | `pages/service/index.vue` | 公共入口，不是第三个巡检页面 |
| M01 我要巡检 | INS-M-002 | `/pages/service/inspection/index` | `InspectionPortalPage` | 路径与规范一致 |
| M02 巡检服务目录 | INS-M-003 | `/pages/service/inspection/catalog` | `InspectionCatalogPage` | 路径与规范一致 |
| 既有服务详情 | 不纳入 I1 | `/pages/service/inspection/detail` | `InspectionServiceDetailPage` | 保留并冻结，不计入本期 |

真实入口链路保持为：

```text
RootAppTabBar 的 SERVICE
→ pages/service/index.vue
→ navigateToInspectionPortal()
→ /pages/service/inspection/index
```

M01、M02 的 `pages` 文件只装载功能模块页面，不承载请求拼装、价格或筛选业务逻辑。

## 3. 移动端目录映射

```text
apps/mobile/src/
├── app-shell/
│   ├── components/RootAppTabBar.vue
│   └── navigation/
│       ├── root-tabs.ts
│       └── service-entry.ts
├── shared/
│   └── city/state/current-city.ts
├── features/inspection/
│   ├── public.ts
│   ├── application/
│   │   └── ports/inspection-host-action-port.ts
│   ├── domain/
│   ├── data/
│   ├── navigation/inspection-routes.ts
│   ├── presentation/
│   │   ├── portal/
│   │   ├── catalog/
│   │   └── detail/             # 既有资产，冻结
│   └── tests/
└── pages/
    └── service/inspection/     # uni-app 生命周期桥接
```

目标依赖方向仍为：

```text
presentation → application → domain
data/infrastructure → domain 定义的接口
```

现有 Portal/Catalog 仍以 presentation 和开发 Fixture 为主，目录查询的 domain、application query、DTO mapper、repository 和模块状态尚未形成完整真实 API 链路。T02 只记录该缺口，不把它表述为已完成。

## 4. 公共能力复用点

| 能力 | 现有复用点 | 当前结论 |
| --- | --- | --- |
| 根 Tab 导航 | `RootAppTabBar.vue`、`root-tabs.ts` | 直接复用，不在 inspection 复制 |
| 服务真实入口 | `service-entry.ts` | 直接复用 |
| 当前城市 | `shared/city/state/current-city.ts` | 唯一共享 Pinia 状态；默认可为空 |
| 巡检路由 | `navigation/inspection-routes.ts` | 提供稳定路径和可序列化查询参数 |
| 宿主动作 | `InspectionHostActionPort` | 城市、消息、客服、详情、需求和根 Tab 均通过类型化端口表达 |
| Pinia | `main.ts` | 复用现有注册 |
| 天气、未读数 | 无真实公共适配器 | 无数据时隐藏，不得硬编码 |
| 城市选择器 | 无完整公共适配器 | 后续由 app-shell/shared 提供 |
| 客服、消息中心 | 无真实公共适配器 | 生产入口保持关闭或隐藏 |
| 定位与权限 | 无公共位置适配器 | 距离排序在能力完成前关闭 |
| HTTP、网络状态、日志、埋点 | 无统一实现 | 后续建立公共适配器，不在 inspection 建第二套 |

`features/inspection/public.ts` 继续只允许导出：

- M01、M02 路由注册和必要路由类型。
- `InspectionHostActionPort` 及动作结果类型。
- 宿主集成必需的最小公共类型。

内部 store、DTO、Fixture、私有组件和请求实现不得导出。

## 5. API 契约映射

T09 已建立 `backend/` 迁移基座，但 T10 尚未定义宿主响应信封、分页基类或错误码基类。接口实现继续采用 `contracts/openapi-inspection-catalog.yaml` 的逻辑语义作为唯一映射，不创建第二套协议：

| 接口 | 逻辑成功体 | 主要错误 |
| --- | --- | --- |
| `GET /api/v1/inspection/portal` | `InspectionPortal` | `INS_CATALOG_CITY_NOT_ENABLED`、`INS_CATALOG_CONFIG_UNAVAILABLE` |
| `GET /api/v1/inspection/filters` | `InspectionFilterOptions` | `INS_CATALOG_CITY_NOT_ENABLED` |
| `GET /api/v1/inspection/services` | `InspectionServicePage` | 参数错误、`INS_CATALOG_LOCATION_REQUIRED`、`INS_CATALOG_INVALID_FILTER`、城市未开通 |

分页逻辑固定为：

```text
page: 从 1 开始
size: 默认 20，范围 1..50
total: 非负整数
hasMore: 是否存在下一页
items: 当前页服务卡
```

逻辑错误体固定为：

```text
code
message
traceId
details?
```

T09/T10 建立 Spring Boot 宿主后：

1. 如果宿主形成统一响应信封、分页或错误码规范，将上述逻辑字段映射进去。
2. 同步更新 OpenAPI 和契约测试。
3. 禁止同时保留“直接响应”和“统一信封”两套客户端协议。

## 6. Fixture 与生产边界

- `contracts/inspection-catalog.examples.json` 和移动端 Fixture 只用于开发、测试与视觉验证。
- 生产构建不得依赖 Fixture。
- 示例价格、评分、服务次数、天气和消息角标不得进入生产默认值。
- 真实 API 接入、DTO mapper、错误映射与缓存属于 T09–T11，不在 T02 实现。

## 7. 详情模块冻结规则

现有 `presentation/detail`、详情领域对象、详情 Fixture 和详情路由全部保持原状。本次不删除、不改造、不补功能。

I1 内部对详情、咨询、预约或发布需求的表达仍以 `InspectionHostActionPort` 和功能开关为边界。当前目录直接进入既有详情路由的行为不作为 I1 合格能力；在进入生产验收前，必须由后续获批任务按宿主端口和功能开关收口。

建议功能开关语义保持：

```text
inspection.catalog.enabled
inspection.request.enabled
inspection.detail.enabled
inspection.customerService.enabled
inspection.distanceSort.enabled
```

I1 测试环境只要求 `catalog` 可用；`request/detail/customerService/distanceSort` 在能力未闭环时不得对生产开放。

## 8. T02 后续边界

T03 只允许核对和补齐移动端骨架与真实入口：

- inspection 公开边界。
- M01/M02 路由壳。
- 底部“服务”到“我要巡检”的真实点击。
- 严格类型和明确空状态。
- 真实入口 E2E 冒烟。

仓库已经存在的后续阶段代码不代表相应任务已通过验收。后续仍须按 `docs/07-codex-task-plan.md` 逐编号核对、最小修正并在验收点停止。
