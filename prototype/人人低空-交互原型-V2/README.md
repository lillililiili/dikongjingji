# 人人低空交互原型 V2

2026 年 12 月 28 日归档。客户 App、飞手端和后台管理系统后续整体改造以这版原型为设计参考。桌面原件与项目中的 01 至 05 文件一致，旧版原型继续保留在相邻目录。

## 在本机预览

双击 `01 启动交互原型.cmd` 启动原型。服务运行时可直接打开 [02 人人低空](02%20人人低空.html)，或使用下表的三端入口。[05 改版说明与验收](05%20改版说明与验收.html) 可离线查看客户版截图与验收清单。

| 预览入口 | 本机归档的界面源码 |
| --- | --- |
| [客户 App](http://127.0.0.1:19360/#client) | [页面与导航](源码快照/editor/apps/mobile/src/pages.json) · [首页](源码快照/editor/apps/mobile/src/pages/home/index.vue) · [商城](源码快照/editor/apps/mobile/src/pages/shop/index.vue) |
| [飞手端](http://127.0.0.1:19360/#pilot) | [页面与导航](源码快照/editor/apps/mobile/pilot/pages.json) · [任务大厅](源码快照/editor/apps/mobile/pilot/pages/hall.vue) |
| [后台管理系统](http://127.0.0.1:19360/#admin) | [模块入口](源码快照/editor/workbench/apps/admin/src/modules.ts) · [业务页面](源码快照/editor/workbench/apps/admin/src/features/) |

原型账号见本机的 `03 原型账号和使用说明.txt`。原型使用独立数据，和日常开发服务的账号分开。双击 `04 停止本机原型.cmd` 可停止这套原型服务。

## 版本与运行依赖

01 和 04 沿用桌面脚本中的本机路径。交互预览依赖 Docker Desktop、[本机原型服务](../../.runtime/bg-v2/README.md) 和独立数据卷。单独复制 HTML 到另一台电脑无法启动三端。

`源码快照/` 保存归档时的三端前端源码、素材、共享模块和预览外框，供后续比对。文件校验值见 [SHA256SUMS](源码快照/SHA256SUMS)。预览服务仍读取 `.runtime/bg-v2/` 下的运行文件，后续修改预览服务不会覆盖这份快照。

账号说明和源码快照仅保存在本机，已排除出 Git。整个原型目录已排除出项目的 Docker 构建上下文。
