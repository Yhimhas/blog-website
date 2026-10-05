# 音乐与阅读功能实施记录

日期：2026-10-04。对应 [原计划](music-sync-and-feature-roadmap-20261004.md)。

2026-10-04 完成源码及本机验收，当时因 SSH 不可达暂未部署。**2026-10-05 已完成正式部署，并启用双平台自动同步、候选检查和每日备份**；实际结果、迁移与回退证据见 [正式部署验收](music-deployment-validation-20261005.md)。下文保留首次实施的验证范围与上线方案。

## 交付内容

| 范围 | 实现 |
| --- | --- |
| 双平台同步 | Registry 分发网易云与 Bilibili metadata Adapter；Bilibili 校验收藏夹/所有者、分页、源总数、失效分类及两遍有序枚举；网易云补齐详情并复查身份和完整 ID 清单 |
| 独立调度 | 每 15 秒认领到期来源，默认 30 分钟周期、90 秒超时、并发 2；数据库 `SKIP LOCKED`、唯一 running、租约和 token 防止重复与过期提交 |
| 失败与空歌单 | 保留成功快照；5 分钟、15 分钟、1 小时、6 小时退避；支持可靠 Retry-After；权限拒绝暂停自动同步；非空变空先结束为待确认，一分钟后复核，不占住 worker |
| 曲库一致性 | 单行 bigint revision 对外使用字符串；读取使用只读 Repeatable Read；分页版本不符返回 `MUSIC_LIBRARY_CHANGED`；导入、来源公开变化及公共可用性变化协调版本与锁顺序 |
| 管理页 | `/admin/music`：添加规范化 URL、显示名、来源启停、自动开关、周期、检查/成功/变化/下次时间、冷却、异步同步与分页历史；包含全局开关、API heap 和 goroutine 状态 |
| 前端跟随 | 可见页面每 60 秒检查版本；隐藏暂停、恢复立即检查；同版本只更新来源状态；完整校验后替换列表，409 最多重试一次；错误保留曲库，播放器、队列、搜索和筛选保持 |
| 推荐 | waiting_candidates/ready 与 published_at；公共音频有界检查，每轮 5 首、每小时最多 20 首、每首 15 秒/512 KiB，共用播放策略、解析、转码与配额；不使用账号 Cookie 探测，不伪造 full 或 available |
| 推荐操作 | `/music/history` 查看最近 30 天；当天旧 ready 空结果由管理员显式补齐并记录原因；非空结果保持固定；无候选与已发布返回明确错误 |
| 播放体验 | 队列查看、下一首播放、移出、顺序/列表循环/单曲循环/随机；音量和模式记忆、需点击的恢复位置提示、逐项检测 Media Session；试听结束停止，错误不无限跳歌 |
| 阅读与编辑 | 共享 Markdown renderer 生成稳定中文锚点和目录、阅读进度、相邻文章、首页真实最近文章；可选自动保存修订，默认关闭，不自动发布，冲突或过期保留输入并暂停 |
| 组件与资源 | MusicSidebar、MusicLibraryPanel、PlaylistStatus、TrackList、PlayerPanel、PlaybackQueue；来源提示抽入 composable；路由按需加载，背景仅加载当前图并提供桌面/手机 WebP |
| 运维配置 | PostgreSQL/race CI、前端 pnpm CI、明确识别数据库测试 SKIP；每日 04:00 上海时间备份 timer/service 模板。GitHub CI 尚未运行，服务器备份 timer 尚未安装启用 |

账号云收藏、全文搜索、播放历史及新的视觉布局设计继续独立排期。原有收藏 ID、历史推荐、文章与管理员会话结构保留，没有添加注册、评论或其他近期计划之外的功能。

## 验证证据

- 前端：type-check、75 项音乐、41 项博客、8 项 SEO、5 项内容测试通过；真实 pnpm 的 production SEO 发布/修改/归档与过期构建拒绝回归通过。开发模式构建使用新的独立输出目录。
- 后端：Go 测试与 vet 通过；独立 PostgreSQL 17 上的 race 回归有 217 个通过项、零失败，仅两个需主动访问上游的 opt-in 测试跳过。包含旧数据迁移演练。
- 数据库覆盖：相同数量改名/排序、共享曲目更新、来源移除不影响其他来源、空结果复核、两实例到期认领、冷却来源不阻塞其他来源、旧租约拒绝提交、停用取消不计上游失败、配置版本冲突及无变化保存、管理权限/CSRF/Origin。
- 迁移演练：在专用 schema 先建立 v6，并放入账号、曲目、来源关系、重复 running、空推荐与历史快照，再执行 v7/v8；业务数据和密码哈希保持，旧 running 保留为 interrupted，历史快照与旧 ready 空结果保持。
- 只读真实来源检查：Bilibili `3549762089` 完整读取 51 条；网易云 `595975585` 完整读取 268 首，两次 ID 枚举一致。结果只写本机隔离验收库。计划基线为 267 首，实测多 1 首，不强制回退上游变化。
- 浏览器：本机真实 API + Vue 页面验证音乐库、搜索保留及更新提示、来源配置保存、中文重复标题定位、原始 HTML 不执行、推荐历史；390×844 viewport 验证无横向溢出并选择移动 WebP。该检查属于手机尺寸模拟，没有宣称真机听验。
- 背景编码：桌面文件约 182–337 KB，手机版约 47–85 KB；原图约 2.97–3.11 MB。原图保留作后续素材源。
- Linux 三个发布二进制可交叉编译；尚未在目标服务器运行新版本、安装新镜像或验证正式音频。

## 配置与上线顺序

新增迁移：[000007](../backend/migrations/000007_music_sync_jobs.up.sql)、[000008](../backend/migrations/000008_recommendation_readiness.up.sql)。配置示例见 [backend/.env.example](../backend/.env.example)。

```dotenv
MUSIC_SYNC_ENABLED=false
MUSIC_SYNC_TIMEOUT=90s
MUSIC_SYNC_CONCURRENCY=2
MUSIC_CANDIDATE_CHECKS_ENABLED=false
```

来源自动开关默认关闭，间隔默认 1800 秒，可在管理页设为 300–86400 秒。`MUSIC_AUTO_SYNC` 保留为兼容别名，新变量明确设置时优先；推荐调度不再调用来源同步。仅打开来源开关时，管理页会提示服务级调度尚未开启。

连接恢复后的步骤：

1. 读取实际 deployment-state、容器归属、数据库迁移状态与空间；使用新 release 目录和镜像，保留当前发布及有效备份。
2. 完成冻结锁文件安装、目标 Linux/PostgreSQL 回归和新镜像构建；按既有备份脚本保存升级前备份并验证可读。
3. 停止旧本站 API/Worker 的接单与写入，再用新 manage 执行迁移；核对账号、来源、曲目、关系和推荐记录。旧 running 会保留为 interrupted，不删除记录。
4. 启动新后端与 Worker，用既有 SEO 发布流程强制生成含新路由的前端；验证 ready、TLS、静态状态、权限和版本分页。
5. 设置服务级同步开关为 true，并通过带版本的管理操作为现有两个来源开启自动同步、保持 30 分钟周期；观察首轮任务、失败保留和 next_sync_at。
6. 验证公开播放及配额后开启有界候选检查；旧当天空推荐需管理员使用显式补齐入口。记录操作原因，不删除或重抽已发布结果。
7. 按 [备份 service](../deploy/blog-backup.service)、[timer](../deploy/blog-backup.timer) 与 [环境示例](../deploy/backup.env.example) 配置版本对应的私密路径，安装 user timer，运行一次备份并检查下次时间。模板不是已启用的任务。

运维同步命令在 `backend/` 执行：

```sh
go run ./cmd/manage sync-music bilibili:3549762089
go run ./cmd/manage sync-music netease:595975585
```

回退优先关闭新调度开关；取消/等待当前任务终态后再检查旧二进制兼容性。保留新增字段与成功曲库，不执行 DROP、force migration 或删除生产数据。

## 本机验收产物与剩余事项

路径相对于仓库根目录：

- `../.validation-cache/music-roadmap-go/`：Go 编译缓存、PostgreSQL/race JSONL 及假凭据测试 fixtures，服务连接不包含生产凭据。
- `../.validation-cache/music-roadmap-postgresql-17/`：官方便携 PostgreSQL、仅回环使用的隔离测试 cluster；未注册系统服务，验收结束后已停止。
- `../.validation-cache/music-roadmap-release-20261004/runtime/bin/`：供后续上线的 Linux 二进制。
- `../.validation-cache/music-roadmap-ui/`：本机页面验收图；[音乐库](../../.validation-cache/music-roadmap-ui/music-final-desktop.png)、[音乐管理](../../.validation-cache/music-roadmap-ui/admin-music.png)、[文章目录](../../.validation-cache/music-roadmap-ui/article-navigation.png)。
- `frontend/dist/music-roadmap-final-20261004/`、`frontend/dist/music-roadmap-validation-20261004/` 与 `frontend/dist/seo-refresh-pnpm validation-Wv29yJ/`：构建验收输出，不是正式站点发布目录。

本机 Vite、测试 API 与 PostgreSQL 已停止，证据与待上线产物保留用于审核和后续部署。仍需完成目标服务器的备份、迁移、容器切换、自动同步启用和首轮验收，以及真机/扬声器听验。文件与测试产物均未混入生产库；服务器不可达期间不把本机通过当作已上线。
