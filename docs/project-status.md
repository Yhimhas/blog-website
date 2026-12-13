# 项目当前状态与文档导航

> 包管理器统一使用 **pnpm**。安装、开发、测试与构建遵循 [包管理约定](package-manager.md)；历史 npm 命令不作为后续操作指引。

更新于 2026-12-13。源码检查基线 `6e8a8be`，本轮提交与隔离结果见[工程升级记录](quality-validation-20261213.md)。最近有记录的正式验收是 [2026-10-05](music-deployment-validation-20261005.md)，功能版本 `a8e322d`、部署修复 `5cd7429`。以下历史结果不代表本次改动已部署。

当前已部署到 Tailscale 内网 HTTPS，应用库迁移、自启与静态刷新通过验收；用户暂无域名，因此公网入口和可信 CA 证书仍待配置。具体证据以记录的版本和环境为准，不能将隔离测试自动视为实际用户和真实设备验收。见 [Docker 部署验收](docker-deployment-validation-20261003.md)。

## 1. 当前架构

- 前端：Vue 3 + TypeScript + Vite；公开页面使用构建时 HTML 快照，浏览器挂载后由 Vue 接管。没有迁移到 Nuxt SSR。
- 后端：Go + Gin + GORM + PostgreSQL；版本化 SQL 由管理命令显式迁移，现有 8 个迁移，10 月 5 日验收为 v8，dirty=false。
- 音乐：平台元数据适配器、每日推荐、匿名播放会话、媒体代理及按需 FFmpeg 转码。普通 API 与媒体使用不同监听端口。
- 接口与运行入口：[OpenAPI](../api/openapi.yaml)、[后端 README](../backend/README.md)、[前端 README](../frontend/README.md)。

## 2. 已实现功能

| 模块 | 当前行为 | 使用入口或实现依据 |
| --- | --- | --- |
| 页面与导航 | 首页、博客列表、文章详情、音乐、关于、登录、后台、本地草稿和 404；响应式样式与动效控制 | [路由](../frontend/src/router.ts) |
| 博客公开读取 | 已发布文章分页、标题/摘要搜索、分类标签筛选、Markdown 渲染；不回退本地示例文章 | [博客 API](../frontend/src/blogApi.ts) |
| 文章管理 | 新建草稿、编辑预览、保存、发布、归档、状态筛选、重新发布；version 冲突保护和未保存提示 | [管理页面](../frontend/src/views/AdminView.vue) |
| 修订草稿 | 已发布文章保存修改进入独立修订；再次发布才替换公开版本，归档保留内容与修订 | [修订实现](../backend/internal/blog/revisions.go)、[迁移 000005](../backend/migrations/000005_post_revisions.up.sql) |
| 分类与标签 | 后台新增、编辑及删除；被文章或修订引用的项目不能删除 | [分类标签实现](../backend/internal/blog/terms.go) |
| 账号权限 | 普通用户和管理员角色、会话恢复与退出、后台权限隔离、Origin/CSRF、登录限流；账号由管理命令创建，无公开注册 | [账号操作说明](user-login.md) |
| 音乐库 | 网易云完整 ID 清单、分批补齐详情、顺序重建及提交前复查；分页读库、搜索、收藏、来源状态与失败原因提示 | [完整歌单实现](netease-playlist-completion-implementation-20261002.md) |
| 同步与容错 | 管理员异步同步和任务查询；快照事务、失败保留旧数据；支持人工导入，Bilibili 与网易云支持独立自动同步和来源管理 | [同步错误分类](music-sync-error-classification-20261002.md) |
| 每日推荐 | 上海日期、定时生成、启动补偿、避免近期重复、数据库锁与同日幂等；今日与历史 API，前端显示今日推荐和推荐历史 | [前端推荐说明](music-recommendations-frontend.md) |
| 播放与定位 | 网易云/Bilibili 统一播放、暂停/恢复、切歌、停止、原站降级；App 级播放器跨路由保留，音乐页之外显示迷你播放器；有可用时长时支持服务端重新定位 | [播放实施记录](music-public-playback-implementation-20261002.md) |
| 播放策略 | full/preview/unknown 完整性模型、试听结束停止；公开策略、逐曲授权记录、私密账号 Cookie 客户端、配额、可信代理及管理员指标 | [公开播放实施](music-public-playback-implementation-20261002.md) |
| SEO 与分享 | 页面元信息与 HTML 快照、持久触发、版本复核、原子切换、重试与资源保留；后台状态复查。当前由 Docker 定时循环运行 Worker，systemd 模板继续保留 | [SEO 说明](seo-and-sharing.md)、[Docker 部署](docker-deployment.md) |

### 当前行为中需要特别注意的部分

- 保存已发布文章的修订不会改变公开正文或触发 SEO；发布修订后增加公开版本，Worker 成功后静态 HTML 更新。
- 启用独立 SEO Worker 定时调度后，发布、更新和归档自动重建并切换新目录。构建期间可继续发布，过期产物不切换。API 成功与静态更新存在延迟，后台展示待更新/失败/已更新/无法确认并定期复查；部署模板未安装时只有 pending 记录，CDN 缓存仍须单独核验。
- 播放进度定位通过 `startSeconds` 创建新会话并由 FFmpeg 定位，不是浏览器直接使用 Range/206；可能需要重新准备音频。试听位置相对于试听片段，未知时长不启用定位。跨路由持续播放不等于刷新或关闭页面后继续播放。
- 同步元数据不代表曲目完整可播；unknown 不会仅因有效音频头或元数据时长变为 full。账号客户端已实现，真实账号权益、音源与轮换仍待实测。
- 本地 Markdown、本地草稿与数据库文章是不同数据源。本地示例文件不会自动导入数据库；账号登录也不代表已有跨设备收藏同步。

## 3. 已有验证证据与边界

| 范围 | 已记录的证据 | 不能据此认定 |
| --- | --- | --- |
| 账号权限 | 隔离 PostgreSQL 角色迁移、权限拒绝、降权、退出和会话失效测试 | 已部署当前生产版本；见 [记录](user-login-validation.md) |
| 完整歌单 | 隔离服务器实际同步目标歌单 267 首，分页读回及顺序验证通过 | 267 首全部完整可播；见 [记录](netease-playlist-server-validation-20261002.md) |
| 公开播放 | 隔离 PostgreSQL/race、独立 Nginx→Go→FFmpeg 媒体管道与浏览器样本播放 | 真实会员账号、生产 CDN、手机和长时间压力验证通过；见 [记录](music-public-playback-implementation-20261002.md) |
| SEO | 核心 PostgreSQL/Linux race 28 项零 SKIP；当前服务器 pnpm 的 8 项 SEO/36 项博客测试及实际 API→timer→production 构建→Nginx 闭环，包含过期拒绝、重试、归档和恢复 | 正式入口已启用、HTTPS/CDN、真实收录与分享平台缓存已验收；见 [最新记录](seo-pnpm-server-validation-20261003.md) |
| 最新博客与播放器 | 修订/归档/分类标签数据库回归与前端恢复回归通过；代码已进入 Docker 部署，匿名播放 Cookie 实测通过 | 正式库实际文章发布、真实音源、手机和人工听验已完成；见 [本轮验收范围](docker-deployment-validation-20261003.md) |

本轮 pnpm 12.4.1 在全新 Docker 文件系统完成冻结锁文件安装、类型检查及 114 项博客/音乐/SEO 回归；服务器数据库/race 共 80 个通过项（含子测试），零 SKIP，并通过实际 Worker 构建、HTTPS 和容器重启检查。此前 77 项结果仅作为历史记录；本机未配置数据库时的 SKIP 不代表数据库通过。

## 4. 剩余工作

维护入口见[工程质量方案](engineering-quality-improvement-20261213.md)。双平台自动同步、音乐管理、推荐历史和每日备份已在 10 月 5 日验收。

### 上线前

- [x] 固化 Docker 启动、Nginx、内网自签 HTTPS、自启、健康检查、迁移及回退说明，见 [部署手册](docker-deployment.md)。
- [x] 数据库集成、备份恢复演练与应用库迁移至 v8 通过，覆盖修订/归档/分类标签及账号保留。
- [x] 隔离验收实际 CLI/systemd/pnpm/Nginx 整套 SEO 闭环，覆盖发布、修订、构建中更新、重复任务、失败重试与归档恢复。
- [x] 内网入口启用 Docker Worker 循环，pnpm 12.4.1 干净安装及静态初次发布 1/1 通过。
- [ ] 取得域名后配置公网入口、可信证书/续期、对应 origin 及 CDN 缓存；当前原应用库没有公开文章，无旧正式静态 assets 可迁移。
- [x] 保存迁移前后备份、独立恢复演练及恢复说明；经用户授权保存服务器外副本。
- [ ] 确认备份与发布目录保留周期、外部通知渠道，每月复核独立恢复。
- [x] 10 月 5 日同步样本为 Bilibili 51 条、网易云 268 首，来源 ready，分页与顺序核验通过。
- [ ] 发布真实文章，并通过当前 HTTPS 入口验收实际歌曲播放、限流、跨页播放及定位；匿名 Cookie 和 FFmpeg 内存管道已验证。
- [ ] 完成手机、真实扬声器、弱网、长时间播放及并发验收。

### 后续完善

- [x] 推荐历史页面、音乐来源与同步任务管理界面。
- [x] [CI 配置](../.github/workflows/ci.yml)包含 PostgreSQL 隔离库、race、前端构建、静态检查和浏览器回归。本轮尚无远程运行记录。
- [ ] 大背景图片优化及移动网络性能评估。
- [ ] 如启用账号音源，完成真实账号受控抽样及对应公开授权配置。
- [ ] 按实际需求决定跨设备收藏、公开注册等扩展，不将普通账号登录视作这些功能已经具备。

10 月 4 日历史记录中 `https://100.96.172.0:8443` 已在 Tailscale 内网运行，3 个 live 容器采用 unless-stopped；其他应用保留。自签证书需要用户信任，公网和可信 CA 不在已完成范围。2026-10-04 已导入 Bilibili 51 条及网易云 267 首，曲库共 318 条；当日此前保存的空推荐未重抽，见 [正式曲库导入](music-library-import-20261004.md)。旧隔离 API 已停用，已按用户要求清理过期验证目录和缓存，服务器剩余约 12 GB。容器日志采用主机默认 3×10 MB 轮转。部署初始状态见 [部署验收](docker-deployment-validation-20261003.md)。

## 5. 文档阅读顺序

1. 本文：了解当前能力和剩余工作。
2. [后端 README](../backend/README.md)、[前端 README](../frontend/README.md)：开发启动、迁移与构建。
3. [账号说明](user-login.md)、[SEO 与分享](seo-and-sharing.md)、[公开播放实施](music-public-playback-implementation-20261002.md)：专题操作和限制。
4. [歌单补齐实现](netease-playlist-completion-implementation-20261002.md)、[歌单服务器验证](netease-playlist-server-validation-20261002.md)：同步实现与实测证据。

早期方案、学习计划、审计和分阶段验收保留在原位置，文件顶部会说明其历史范围。历史文档中的“尚未实现”、当时的连通性、测试数量、进程和端口状态仅代表记录时点，不能覆盖后续实现。

## 6. 保留产物与维护约定

历史构建目录、源码传输包、验证截图、工具链、测试 schema 和隔离容器均未删除。具体名称见各验收记录的“保留产物”章节；不在这里复制易过期的进程清单。本次新增 SEO 构建与文件系统验证产物见 [刷新记录](seo-auto-refresh.md)。

后续功能完成时同步更新本文的功能表和待办项；新验收记录注明代码版本、环境、通过范围及未验证内容。配置细节维护在专题文档和环境示例中，本文只保留入口，避免多份配置说明互相冲突。项目文档使用相对路径。
