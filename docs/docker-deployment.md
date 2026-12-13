# Docker 部署与回退手册

更新于 2026-12-13，源码检查基线 `6e8a8be`。最近正式验收为 [2026-10-05](music-deployment-validation-20261005.md)，功能版本 `a8e322d`，部署修复 `5cd7429`。本次改动仅通过[隔离验证](quality-validation-20261213.md)，尚未上线。

## 新版本发布与复核

1. 每次构建在 Compose 环境提供 `FRONTEND_BUILD_ID`，例如提交短哈希加流水号。字母或数字开头，只用 ASCII 字母、数字、点、下划线或连字符，不超过 128 位。它会公开写入 HTML，不能含密钥。变更输出配置时换新值，重试同一镜像复用原值。通过 Compose build args 写进镜像。Docker Worker 的 env 文件不要覆盖该值，独立 systemd 部署需在服务环境指定。
2. 先创建 `BLOG_SITE_DIR` 下的 `operations/`，与站点同属 Worker 运行用户（容器 UID 1000），权限 0700。API 只读挂载此目录，Nginx 仅提供 current 和 assets。更新 Nginx 模板后检查长文入口 2 MiB，其他 API 仍为 256 KiB。先停旧 Worker 调度，再启动新 Worker。保留兼容旧镜像与所有发布目录。旧 manifest 缺失标识时自动重建，期间旧页面继续服务。
3. Docker 启动健康仅能确认首页存在。管理员查看 Worker 预期值、当前值、积压与告警。CLI 持锁退出 75，构建过期退出 76，均需等待下一轮。镜像更新后须再完成下面的部署复核。
4. 在主机导出 `BLOG_SITE_DIR`、`BLOG_BACKUP_OUTPUT`（每日任务专用目录）、`VITE_SITE_URL`（不带末尾斜杠的 HTTPS origin）、`FRONTEND_BUILD_ID`，确保 Node.js 24 或 22.18+ 信任站点证书。自签证书通过 `NODE_EXTRA_CA_CERTS` 指定公开证书。将下列 `RELEASE` 和 `PROJECT` 指向目标版本与项目，在生产目录下运行。

```sh
set -o pipefail
docker compose --env-file "private/$RELEASE/compose.env" \
  -f "releases/$RELEASE/deploy/compose.yaml" -p "$PROJECT" \
  exec -T seo-refresh ../bin/seo-refresh --status |
  node "releases/$RELEASE/deploy/check-site.mjs" --verify
```

复核要求 manifest 与数据库 sourceId、revision、appliedRevision 一致，Worker 已确认预期构建，首页和音乐页 meta 匹配，资源、ready 和备份可读，公开 manifest 返回 404。失败时保留原站并排查报告，不能根据 CLI 退出 0 单独判定发布成功。

## 独立检查

[用户服务](../deploy/blog-check.service)与[定时器](../deploy/blog-check.timer)在站点容器外运行。将二者安装到用户 systemd 配置，按主机调整 Node 路径，`blog-web/production/private/check.env` 需包含上述检查环境及 `BLOG_CHECK_SCRIPT`（当前版本检查脚本路径）。服务以与 Worker 相同的主机 UID 读写状态，需有备份读取权限。首轮人工执行 `systemctl --user start blog-check.service`，检查日志和管理员页面，再启用 `blog-check.timer` 并确认无人登录时仍可运行。检查失败退出非零，输出 JSON 到 journal，原子更新 `operations/check.json`。站点进程全停仍能检查。主机停机、外部告警送达需要另配站外探针和通知渠道。

- 空闲或退避中 90 秒无心跳、构建超过超时加 60 秒、积压达 10 分钟或连续失败 3 次会告警。正常间隔 15 秒，失败退避为 30、60、120、300 秒。持锁和过期分别计数。3 分钟无独立检查记录，后台显示 `monitor-stopped`。
- 最近成功备份超过 30 小时、dump 不可读或 SHA-256 不符会告警。每月将备份恢复到独立空库，核对迁移、账号、文章、曲目与有效关联，记录耗时与备份时间。
- 分别报告站点、备份盘使用率和发布、未生成 manifest 的目录、assets、备份字节数。80% 预警，90% 严重。按实际访问量与恢复目标确定保留周期，至少保留当前目录、上个兼容版本及仍被旧页面使用的资源。日志单独按既有 Docker 轮转规则核对。脚本不执行清理。

## 当前入口和目录

当前没有域名，入口为 `https://100.96.172.0:8443`，仅绑定服务器的 Tailscale 地址。`http://100.96.172.0:8088` 跳转到 HTTPS。访问设备需能连接该 Tailscale 网络。

使用 IP SAN 自签证书，浏览器尚未信任时会显示证书警告。本机公开证书为 `../.validation-cache/production-deployment-20261003/server-certificate.crt`，私钥只在服务器。证书信任由用户自行处理，不修改客户端信任库。取得域名后需更换入口、可信证书以及 API/SEO 的 origin，再重建页面；当前不具备公网访问或公开搜索收录条件。

服务器目录以下均相对于登录用户主目录：

- `blog-web/production/releases/$RELEASE/`：源码、二进制、部署配置与日志。
- `blog-web/production/private/$RELEASE/`：API、Worker、Compose 的私密环境文件，权限 0600。
- `blog-web/production/private/tls/`：证书与私钥，私钥权限 0600。
- `blog-web/production/site/`：Worker 与 Nginx 共享的 releases、current 和 assets；旧目录保留，不合并 HTML。
- `blog-web/production/backups/`：迁移前后数据库备份、恢复演练结果和元数据。
- `blog-web/production/deployment-state.json`：版本、镜像和配置位置，不包含数据库密码。

10 月 5 日验收项目为 `blog-production-music-final-20261005`。以下命令的 RELEASE 和 PROJECT 以实际部署记录为准。API 和媒体仅监听回环 8081/8082，Nginx 使用 Tailscale 8088/8443，未占用已有 8080、18081/18082 或其他应用端口。PostgreSQL 继续使用已有服务器实例。

## 常用运维命令

从服务器用户主目录进入生产目录后执行，环境文件只传路径，不将数据库 URL 放入命令参数：

```sh
cd blog-web/production
docker compose --env-file private/$RELEASE/compose.env \
  -f releases/$RELEASE/deploy/compose.yaml -p "$PROJECT" ps

docker compose --env-file private/$RELEASE/compose.env \
  -f releases/$RELEASE/deploy/compose.yaml -p "$PROJECT" logs --tail 50 api seo-refresh nginx

curl --cacert private/tls/site.crt https://100.96.172.0:8443/api/v1/ready
```

三个容器采用 `restart: unless-stopped`，Docker 和 PostgreSQL 已设置开机启动。已实测容器重启恢复，没有为验收重启整台服务器。手动 stop 后容器不会自行启动；需要时用 `up -d --no-recreate --wait` 恢复。

后台文章发布、修订发布、归档通过数据库持久版本触发 Worker。停止后 pending 保留；恢复后继续处理。进入后台核对静态状态，不将 API 成功直接当作 HTML 已更新。故障检查 `api` 健康、Worker 日志、目录权限和数据库迁移，不能直接改 appliedRevision。

按用户确认，本站 Docker 日志采用主机默认轮转：json-file，每个服务最多 3 个日志文件、每个 10 MB；达到上限时最旧的容器日志按轮转策略处理，不无限保留。Compose 不覆写轮转参数，实际配置可通过 docker inspect 查看。此授权仅适用于正常日志轮转；旧发布目录、备份和其他文件继续保留。10 月 3 日记录剩余约 9.6 GB，当前数值需实测，应定期检查占用；Docker prune、Compose down、卷删除和其他旧文件删除不属于默认运维步骤。

## 准备后续版本

使用新的 release 目录，不覆盖当前源码、私密配置或旧发布产物。以下命令在新的源码根目录执行：

```sh
mkdir -p runtime/bin
cd backend
CGO_ENABLED=0 go build -buildvcs=false -trimpath -o ../runtime/bin/api ./cmd/api
CGO_ENABLED=0 go build -buildvcs=false -trimpath -o ../runtime/bin/manage ./cmd/manage
CGO_ENABLED=0 go build -buildvcs=false -trimpath -o ../runtime/bin/seo-refresh ./cmd/seo-refresh
cd ..
node deploy/prepare-tooling.mjs 12.4.1 ../../../music-playback-tools/yt-dlp
```

使用实际可访问的 yt-dlp 相对路径。这里的 12.4.1 是本次已验收运行时，项目要求仍是 `>=11.19.0`；换版本需重新验证。pnpm archive 校验 registry SHA-512；工具文件已存在时拒绝覆盖。

[Dockerfile](../deploy/Dockerfile.runtime) 使用新的容器文件系统执行 `pnpm install --frozen-lockfile`、类型检查、博客/音乐/SEO 测试。使用可配置 HTTPS Alpine 源，保留 TLS 与 APK 签名验证。pnpm launcher 提供 Go 可以直接执行的 shebang，避免 pnpm 12 registry 原始入口的 exec format error。应用凭据、日志和本机 node_modules 不进入构建上下文。

新的 Compose 私密配置需给出 BLOG_IMAGE、BLOG_API_ENV、BLOG_SEO_ENV、BLOG_SITE_DIR、BLOG_TLS_DIR 和 BLOG_NGINX_CONF，值对应新的版本及既有共享站点。私密文件只存在服务器，权限 0600。先构建并验证新镜像、备份数据库及演练迁移，再执行实际升级。

为了保留旧容器，新版本切换使用新的 Compose 项目名；先停止旧项目的 API/Worker/Nginx，并将退役容器 restart policy 改为 no，再启动新项目，避免争抢同一端口或开机同时运行。仅操作确认归属本站的容器，不停止 AstrBot、natfrp 或历史隔离 API。

## 备份和恢复

[备份脚本](../deploy/backup-database.py) 在服务器执行，凭据通过私密环境文件读入进程，数据库密码不出现在命令参数中：

```sh
cd blog-web/production
python3 releases/$RELEASE/deploy/backup-database.py \
  --env-file private/$RELEASE/api.env \
  --output backups/manual
```

每次备份创建新的文件和 SHA-256 元数据，文件权限 0600。失败的 partial 文件保留，不覆盖或删除旧备份。建议每次升级前后以及内容维护后执行；10 月 5 日验收已启用每日自动备份。

迁移前备份已恢复到独立 PostgreSQL 17 容器，并在恢复库实测 000001→000006。恢复演练没有连接应用库；原账号保留为 admin。部署后另有一份数据库备份，经用户明确授权复制到本机，哈希核对后限制 ACL。备份包含密码哈希和站点数据，应按私密数据保存。

实际恢复时先停止本站写入和 Worker，再将选定备份恢复到**新的数据库或独立 PostgreSQL 容器**，核对数据/迁移及账号。不要直接对当前库使用 clean、DROP 或重置命令。验证后通过新的私密环境文件把 API 和 Worker 一起指向恢复库；SEO sourceId 与恢复库匹配后重新生成当前页面。原库和旧静态目录继续保留。

## 回退流程

1. 保留上个已验收且兼容当前数据库的镜像、构建标识、配置与备份。
2. 应用升级失败时，停止新项目，保留新容器及日志；核对旧应用是否兼容当前数据库后，启动已验证旧镜像与配置。不要把镜像回退等同于数据库回退。
3. 前端回退使用相应源码/运行时对当前公开数据重新构建，可在对应 Worker 容器执行现有 CLI 的 `--force`，再检查静态状态和 404。不能直接切回旧 HTML 目录，避免恢复已归档内容。
4. 数据库不兼容或数据损坏时，按上一节恢复到新库并验证后再切换，原库保留。迁移仅向前；不强行改 dirty/version。

旧版镜像如不支持构建标识，需按其历史手册手工强制构建并逐项复核。优先保留已经支持构建标识的兼容版本。
