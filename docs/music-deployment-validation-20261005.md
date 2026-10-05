# 音乐与阅读功能正式部署验收

日期：2026-10-05，时间均为 Asia/Shanghai。对应 [实施记录](music-roadmap-implementation-20261004.md)。

**正式部署完成，双平台自动同步、有界候选检查和每日备份已启用。** 入口：[音乐空间](https://100.96.172.0:8443/music)、[音乐管理](https://100.96.172.0:8443/admin/music)、[推荐历史](https://100.96.172.0:8443/music/history)。管理页仍需原管理员登录，账号密码未修改。

## 发布与数据

- 功能 commit `a8e322d`，部署换行修复 commit `5cd7429`。新镜像 `blog-production:release-20261005-a8e322d`，image ID `sha256:2de73da00ef58622408d5ff2efe8849fa5408c059bfb2e22f605c0ad1c0e879f`。
- 当前 Compose 项目 `blog-production-music-final-20261005`；API、Worker、Nginx 均健康，采用 unless-stopped。日志实际为 json-file、每服务 3×10 MB。
- 旧正式项目及初次验证项目的容器已停止、restart=no，保留用于回退；没有停止 AstrBot、natfrp 或删除旧镜像、容器、卷、发布目录和有效备份。
- 升级前 v6、dirty=false、1 个账号、318 条曲目、318 条 active 关系、4 份推荐记录、3 个推荐项。先备份恢复演练，再停止旧本站写入并追加停写备份，升级到 v8、dirty=false；迁移后账号哈希、曲目、关系、文章及历史推荐数量一致。
- 首轮自动同步在 03:04 完成：Bilibili 51 条，无增删；网易云 268 首，较正式基线新增 1 首。当前曲库 319 条。两来源启用自动同步、周期 1800 秒，首轮错误码为空、连续失败 0。
- 后续状态核对时三个容器已连续运行约 13 小时，两来源仍为 ready。最近成功同步分别为 15:45 与 15:44，证明独立调度持续运行；公开曲库版本为 `71`，包含公共可用性变化。
- 2026-10-05 已发布的 3 首推荐保留原内容，没有重抽。历史空推荐保留，显式补齐接口的日期和非空约束继续生效。

## 验证结果

| 验证 | 结果 |
| --- | --- |
| 目标 Linux/PostgreSQL race | 215 个通过项，数据库、SEO、权限集成零 SKIP；主机未安装 FFmpeg 的用例另在镜像补跑 |
| 实际镜像编解码 | 完整 playback 测试通过，包括 FFmpeg 取消、配额、HTTP 音频、多容器格式和定位测试 |
| 镜像依赖与前端 | pnpm 12.4.1 干净 frozen-lockfile 安装、type-check、75 项音乐、41 项博客、8 项 SEO 回归通过 |
| 备份恢复演练 | 升级前 custom dump 恢复到隔离容器的新库后迁移 v6→v8；账号哈希和业务行数保持 |
| 实际 Worker | 新镜像执行 Go Worker → pnpm production 构建 → 原子发布，生成音乐管理和历史路由 |
| HTTPS 与路由 | 指定原站证书校验；首页、音乐、历史、音乐管理、ready 为 200；未知页和私有 manifest 为 404 |
| 权限与版本 | 匿名音乐管理与系统状态 401；旧 libraryVersion 返回 409 MUSIC_LIBRARY_CHANGED；来源及分页版本一致 |
| 正式音频抽样 | 每平台 1 首，经 HTTPS 会话各读取 65,536 字节，在内存中解码为非零 PCM；Bilibili 为 audio/mp4、网易云为 audio/mpeg，完整性仍标 unknown，没有擅自升级 full |
| 每日备份 | user timer 已启用，linger=yes；手动一轮和 04:05 的定时一轮均成功，ExecMainStatus=0 |

候选检查已设置 `MUSIC_CANDIDATE_CHECKS_ENABLED=true`。同步与推荐继续使用独立调度；候选每轮最多 5 首、每小时最多 20 首、每首最多 15 秒/512 KiB，共用既有播放策略及配额，音频不落盘。

现有 IP 自签证书在 Codex 内置浏览器中未受信任，浏览器返回证书错误，未绕过警告或修改客户端信任库。本轮正式入口采用指定证书完成 HTTPS/API 校验；本机真实 Vue 浏览器验收继续见实施记录。真机和扬声器听验由使用者完成。

## 构建修正

首次新镜像中 pnpm launcher 的 CRLF shebang 导致 Linux 报 `pnpm: not found`。修复 [换行约定](../.gitattributes)，仅将部署 shell 文件固定为 LF；新 archive 的 shebang 字节校验及实际 Docker 构建通过。没有改用 npm 或其他包管理器。

## 运维位置与回退

服务器路径相对于登录用户主目录：

- `blog-web/production/releases/release-20261005-a8e322d/`：源码、Linux 二进制、工具与 validation 日志。
- `blog-web/production/private/release-20261005-a8e322d/compose-final.env`：当前 Compose 环境，API 指向同目录 `api-candidates.env`；私密配置保留权限 0600。
- `blog-web/production/deployment-state.json`：当前项目、版本、镜像及前一版本信息。
- `blog-web/production/backups/release-20261005-a8e322d/`：升级前、停写前备份与恢复/迁移校验；首份备份 SHA-256 为 `b7f725d9cccee660ba60fa6556677de4918316ac2922e7f57db26eb6924fce36`。
- `blog-web/production/backups/daily/`：每日 custom dump 与哈希元数据，权限受限。定时为每天 04:00 加最多 10 分钟 jitter；下一次为 2026-10-06 04:09:27。
- `.config/systemd/user/blog-backup.service`、`blog-backup.timer` 与 `blog-web/production/private/backup.env`：每日备份配置。linger 保证退出 SSH 后仍运行。

常用命令从 `blog-web/production/` 执行：

```sh
docker compose --env-file private/release-20261005-a8e322d/compose-final.env \
  -f releases/release-20261005-a8e322d/deploy/compose.yaml \
  -p blog-production-music-final-20261005 ps
systemctl --user list-timers blog-backup.timer
systemctl --user status blog-backup.service
```

回退先关闭新同步和候选检查并等待任务终态；保留数据库 v8 新字段，不能 DROP 或 force migration。已验证但候选检查关闭的中间项目 `blog-production-music-20261005` 可用于功能开关回退；如回旧镜像，必须同时按旧源码重新构建前端，避免新客户端调用旧 API。详见 [原部署手册](docker-deployment.md)。

## 验收产物

本机路径相对于仓库根目录：`../.validation-cache/music-roadmap-deploy-20261005/` 保存源码/二进制归档、部署脚本和不含生产凭据的验收摘要，没有下载新的生产数据库备份。

隔离 PostgreSQL 测试容器 `blog-music-tests-20261005-a8e322d` 已停止；其中测试 schema、恢复演练库及对应卷保留。编解码验证和一次性强制发布容器已退出；旧版本、测试容器、构建缓存和日志均保留，不进行 prune 或删除。收尾时服务器剩余约 11 GB。
