# Inspection 模块

## 1. 模块职责

`inspection` 是移动端巡检限界上下文。本期巡检目录 I1 只包含：

- M01 `inspection-portal`：INS-M-002，我要巡检入口。
- M02 `inspection-catalog`：INS-M-003，巡检服务目录。

服务详情、需求发布、咨询、预约、报价、订单和支付不属于 I1。

## 2. 路由

| 模块 | 路径 | 页面壳 | 功能页面 |
| --- | --- | --- | --- |
| M01 | `/pages/service/inspection/index` | `pages/service/inspection/index.vue` | `InspectionPortalPage` |
| M02 | `/pages/service/inspection/catalog` | `pages/service/inspection/catalog.vue` | `InspectionCatalogPage` |

真实入口必须从首页顶部频道“专业服务”（或推荐频道大卡“找专业服务”、金刚位“专业服务”）进入，频道内默认选中“巡检”；旧的公共“服务”Tab 路由 `/pages/service/index` 只做重定向（AGENTS.md V2.2 §2、§9）。自动化测试不得直接输入内部路由代替入口可达性。

页面壳只负责装载和 uni-app 生命周期桥接；请求、映射、价格规则、筛选与权限判断不得进入页面壳。

## 3. 公开边界

模块外只能通过 `public.ts` 使用 inspection：

- M01、M02 路由和路由查询类型。
- `InspectionHostActionPort`。
- `ActionResult`、`InspectionRequestInput` 等必要公共类型。

不得从模块外依赖：

- 内部 store。
- DTO、Fixture 或 repository 实现。
- Portal/Catalog 私有组件。
- 详情模块内部类型或组件。

## 4. 依赖方向

```text
presentation → application → domain
data/infrastructure → domain 中定义的接口
```

- `domain` 不依赖 Vue、uni-app、HTTP 或具体 UI 组件。
- `presentation/portal` 与 `presentation/catalog` 不互相读取页面状态。
- 共享代码只有确实被 M01/M02 共用时才进入 `presentation/shared`。
- 路由、请求、状态和视图不得集中在单个页面文件中。

## 5. 公共能力映射

| 能力 | 使用位置 | 规则 |
| --- | --- | --- |
| 根导航 | `app-shell/components/RootAppTabBar.vue` | 复用五项公共 Tab |
| 服务入口 | `app-shell/navigation/service-entry.ts` | 构成真实点击链路 |
| 当前城市 | `shared/city/state/current-city.ts` | M01/M02 使用同一 `currentCity` |
| 巡检路由 | `navigation/inspection-routes.ts` | 只序列化稳定查询参数 |
| 宿主动作 | `application/ports/inspection-host-action-port.ts` | 未闭环能力返回类型化结果 |

天气、消息、客服、城市选择、位置权限、HTTP、网络状态、日志和埋点目前没有完整公共适配实现。后续应在 app-shell/shared 建立宿主能力；inspection 不得复制或伪造。

## 6. 目录 API 逻辑契约

事实源：

- `contracts/openapi-inspection-catalog.yaml`
- `contracts/inspection-catalog.examples.json`

本期只读取：

```text
GET /api/v1/inspection/portal
GET /api/v1/inspection/filters
GET /api/v1/inspection/services
```

服务分页逻辑为 `page/size/total/hasMore/items`，错误逻辑为
`code/message/traceId`。T10/T11 已建立后端和客户端真实链路：

```text
presentation
→ contracts/inspection-runtime
→ application/catalog/InspectionCatalogQuery
→ domain/repositories/InspectionCatalogRepository
← data/repositories/HttpInspectionCatalogRepository
← data/sources/InspectionApiSource
```

客户端必须遵守：

- 只依赖 DTO，不依赖数据库对象。
- DTO 通过 mapper 转为领域或页面模型。
- 金额使用最小货币单位整数。
- 排序、分类和筛选使用稳定编码。
- 无真实评分、次数、天气和未读数时隐藏。
- 旧请求不得覆盖新查询。

## 7. 本地联调

完整的本地环境、Android 调试基座、正式包前置、HTTPS 和回滚流程见
[`docs/08-delivery-deployment.md`](../../../../../docs/08-delivery-deployment.md)。

先启动 `backend` 的 6789 服务，再在 `apps/mobile` 运行：

```powershell
npm.cmd run dev:h5 -- --host 0.0.0.0 --port 5182 --strictPort
```

- H5 开发默认请求同源 `/api/v1/inspection`，Vite 只在开发时代理到
  `http://127.0.0.1:6789`。
- Android 模拟器可打开 `http://10.0.2.2:5182`；如直接访问受限，可使用
  `adb reverse tcp:5182 tcp:5182` 后从模拟器访问本机转发端口。
- 原生 App 和生产 H5 应显式配置
  `VITE_INSPECTION_API_BASE_URL=https://<可信域名>/api/v1/inspection`。
- 生产环境拒绝非 HTTPS 的绝对 API 地址；不得把 `localhost`、
  `127.0.0.1` 或 `10.0.2.2` 写入生产环境配置。

## 8. Fixture 规则

现有 Fixture 仅允许在 development/test 中用于布局和自动化验证：

- 生产构建不得引用。
- 不得将示例城市、价格、评分、服务次数、天气或角标当作真实数据。
- M01/M02 接入真实 API 后，Fixture 仍只作为测试输入保留。

## 9. 详情模块冻结

仓库内已有 `presentation/detail`、详情领域对象、详情 Fixture 和 `/pages/service/inspection/detail` 路由。用户已确认：

- 保留现有文件和路由。
- 冻结开发，不扩展、不修正、不纳入 I1。
- 不作为 M01/M02 的完成证据。
- 只有进入 I2 并取得独立授权后才允许继续。

I1 对详情、需求、咨询和预约只能发出 `InspectionHostActionPort` 类型化意图，并受生产功能开关控制。

## 10. 分阶段约束

- T02：只维护本 README 和项目映射。
- T03–T08：按任务编号逐步核对移动端骨架、M01、M02 和状态。
- T09–T10：建立数据库迁移与只读 API。
- T11：接入真实 API，移除生产 Fixture 引用。
- T12–T14：自动化、视觉、性能和真机验收。

已有代码不等于对应阶段已验收；每个用户验收点仍按 `docs/07-codex-task-plan.md` 停止。
