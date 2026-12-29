# 人人低空飞手版

本目录是飞手版 uni-app 的入口。它与客户版共用身份认证、令牌刷新、网络请求和北京时间格式化。飞手业务请求与任务列表组件位于 `../src/features/pilot/`。飞手和客户分别打包、使用独立的 H5 会话存储命名空间。图标采用协作者原型中的标记。

从 `apps/mobile` 运行。

| 用途 | 命令 | 结果 |
| --- | --- | --- |
| 本地热更新 | `npm run dev:pilot` | 浏览器打开 `http://127.0.0.1:5198/`，默认使用 `http://127.0.0.1:18545`。 |
| 构建 H5 | `npm run build:pilot:h5` | `dist/pilot/build/h5/` |
| 构建 Android、iOS 共用的 APP-PLUS 资源 | `npm run build:pilot:app` | `dist/pilot/build/app/` |
| 客户版 | `npm run dev:h5`、`npm run build:h5` | 继续使用原客户版页面清单和输出目录。 |

独立测试后端地址可通过 `VITE_INSPECTION_API_BASE_URL` 指定。App 真机使用设备可访问的地址。正式构建通过环境传入 HTTPS API。签名、DCloud AppID 归属、应用市场资料以及 Android/iOS 安装测试需在发布准备时核验。

构建前会检查 API 地址。使用 `UNI_OUTPUT_DIR` 可为每次验收指定独立的绝对输出目录。专用调试基座连接本机 HTTP 时须显式开启 `VITE_INSPECTION_ALLOW_INSECURE_LOCAL_API`，局域网验机使用 `VITE_INSPECTION_ALLOW_INSECURE_LAN_API`；发布时这两项都应关闭。

服务商在 Web 工作台的“飞手管理”开通账号，飞手用登记手机号与初始密码登录。由服务端核实身份、所属机构与在职状态。飞手签入后可在“我的”改密码，修改成功后用新密码重新登录。
遗忘密码时由本机构操作员在飞手管理中重置。

任务大厅和“我的任务”按开工时间合并本机构的巡检和专业服务飞行作业。巡检按次接单，已付首款且已排期的无人承接巡检进入大厅。通用服务订单由操作员发布具体飞行作业；飞手可先接单，待操作员启动整单后再登记到场开工、记录进度和现场完成。服务成果由操作员交付。接单后可查看现场细节，巡检的完整电话另走带审计的接口。大厅按服务端总数和分页展示，任务操作使用对应来源的 API、幂等键和版本号。

本地独立库的界面记录见[登录](../../../docs/evidence/pilot/app-login-375.png)、[任务大厅](../../../docs/evidence/pilot/app-hall-375.png)、[窄屏空列表](../../../docs/evidence/pilot/app-tasks-320.png)、[个人资料](../../../docs/evidence/pilot/app-mine-375.png)。登录页的航空主图为本地品牌插画，任务、排期、联系人、提醒、协议均由接口读取。界面调整和验收见[飞手端联调验收](../../../docs/redesign/14-飞手端联调验收.md#飞手端界面改版)。现场登记与客户验收的联调由 `e2e/pilot-inspection.spec.ts` 覆盖，账号生命周期、浏览器键盘操作和断网恢复由 `e2e/pilot-account.spec.ts` 覆盖。运行这些测试须提供独立测试环境，设置 `E2E_PILOT_URL` 指向已启动的飞手 H5，禁止指向日常数据库。
