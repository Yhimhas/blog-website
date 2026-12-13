# 前端代码规范渐进改进方案

**2026-12-13 · 改造前基线 `4845d12`**

截至 `b83a9f7`，播放器首批排版、全部 TS 和 Vue 文件的额外规则检查及新增文件自动检查已落地。下文保留改造前的统计和实施建议，便于对照。当前检查范围与剩余文件的处理流程见[前端 README](../frontend/README.md)，实施结果见[验收记录](quality-validation-20261213.md)。

建议首批只处理 [useMusicPlayer.ts](../frontend/src/useMusicPlayer.ts) 和 [musicPlaybackApi.ts](../frontend/src/musicPlaybackApi.ts)。两者共同负责播放会话，已有行为测试，适合先验证扩展检查范围的流程。每批落地后，CI 应持续检查这批文件，后续新增文件也应自动进入检查范围。

本文细化[工程质量提升方案](engineering-quality-improvement-20261213.md)第 7 节。原方案中拟新增的 `lint`、`format:check`、`test:e2e` 已经接入，现有交付记录见[工程升级与隔离验证](quality-validation-20261213.md)。

## 1. 当前检查覆盖到哪里

统计对象为 Git 跟踪的 `frontend/src`、`frontend/scripts`、`frontend/e2e` 下的 `.ts`、`.vue`、`.js`、`.mjs` 文件。按文件数统计，CSS、内容、依赖、构建目录及前端根目录配置单独处理。这里的覆盖率只衡量检查范围，与测试覆盖率无关。

| 目录 | 文件数 | 进入 lint 命令 | 启用额外 TypeScript 规则 | 进入 format:check |
| --- | ---: | ---: | ---: | ---: |
| src | 59 | 59 | 9 | 9 |
| scripts | 19 | 19 | 0 | 1 |
| e2e | 1 | 1 | 1 | 1 |
| 合计 | 79 | 79 | 10 | 11 |

- [package.json](../frontend/package.json) 中的 `lint` 执行 `eslint src scripts e2e`。[ESLint 配置](../frontend/eslint.config.js)为这三个目录提供基础规则，并给 Vue 模板增加专项检查。表中额外规则指启用了 `@typescript-eslint/no-unused-vars` 的那组配置，未启用要求类型信息的全面检查。
- `playwright.config.ts` 已配置额外规则，却在 `lint` 命令的目录之外。`format:check` 另外包含 `playwright.config.ts` 和 `eslint.config.js`，所以实际格式检查共 13 个文件。`vite.config.ts` 目前未进入这两个命令。
- [Prettier 配置](../frontend/.prettierrc.json)使用单引号、省略非必要分号、建议行宽 110。行宽用于指导排版，长字符串和 URL 不宜为满足数字目标而改写。

本机使用 Node.js 24.22.1 和 pnpm 11.25.0，现有两项命令均通过。将换行统一为 LF 后，在内存中对 79 个文件逐个调用 Prettier，66 个文件的输出有差异。若全量格式化，会让播放器、管理页和测试脚本同时产生大量排版变更。

| 文件 | 当前行数 | 仅模拟 Prettier 后 | 建议 |
| --- | ---: | ---: | --- |
| `src/useMusicPlayer.ts` | 215 | 322 | 首批，单独审查异步流程 |
| `src/musicPlaybackApi.ts` | 59 | 128 | 首批，核对接口解析和错误映射 |
| `scripts/music-playback.test.mjs` | 207 | 644 | 测试文件单独提交，保留可读的行为基线 |
| `src/views/AdminMusicView.vue` | 42 | 365 | 单页独立改动，检查表格、表单和样式 |
| `src/views/AdminView.vue` | 307 | 726 | 独立于编辑逻辑重构提交 |

行数只用于估计审查工作量。上表没有将模拟结果写回源码。

## 2. 首批示例：播放器与播放 API

### 2.1 先复现新增规则会报告什么

以下命令均在 `frontend/` 运行，沿用[包管理约定](package-manager.md)。先执行当前检查，再以 ESLint 的内存配置把两个文件加入现有额外规则组。此命令不写入配置或源码，可用于 PowerShell 7 和 Bash。

```sh
pnpm run lint
pnpm run format:check
pnpm exec node --input-type=module -e '
import { ESLint } from "eslint"
import config from "./eslint.config.js"
const files = ["src/useMusicPlayer.ts", "src/musicPlaybackApi.ts"]
const rules = config.find(c => c.rules?.["@typescript-eslint/no-unused-vars"])
if (!rules) throw Error("找不到现有 TypeScript 规则组")
const lint = new ESLint({ overrideConfig: [{ ...rules, files }] })
const results = await lint.lintFiles(files)
console.log((await lint.loadFormatter("stylish")).format(results))
if (results.some(r => r.errorCount || r.warningCount)) process.exitCode = 1
'
```

在基线提交上，最后一条命令预期退出 1。唯一错误位于 `useMusicPlayer.ts` 第 7 行，`PlaybackMode` 在本地导入后没有使用。第 8 行已从队列模块直接转出该类型，[PlaybackQueue.vue](../frontend/src/components/PlaybackQueue.vue) 依赖这一导出。只需去掉导入列表中的多余绑定。

```diff
-import { enqueueNext, pickTrack, removeQueued, type PlaybackMode, type QueueCursor } from './playbackQueue.ts'
+import { enqueueNext, pickTrack, removeQueued, type QueueCursor } from './playbackQueue.ts'
 export type { PlaybackMode } from './playbackQueue.ts'
```

以上是建议补丁。应用后重复试跑应退出 0，再执行 `pnpm run type-check` 核对组件类型引用。后续重组 ESLint 配置时，优先用第 4 节的有效配置检查替代这段临时试跑。

### 2.2 把排版、规则与逻辑分开审查

建议同一 PR 内分三个提交，合并前一起通过 [CI](../.github/workflows/ci.yml)。

| 提交 | 允许的改动 | 审查重点 |
| --- | --- | --- |
| 1. 排版 | 仅格式化两个目标文件 | 检查事件回调、条件分支、字符串和注释归属，保留原操作顺序 |
| 2. 规则修复 | 去掉未使用的类型导入 | 保留类型转出；不改会话、错误处理或队列行为 |
| 3. 持续检查 | 将两文件加入 ESLint 额外规则组和 Prettier 检查范围 | 检查目录不变时，额外规则覆盖 10 → 12，格式检查覆盖 11 → 13 |

实施第一个提交时只对明确的路径使用 `--write`。下面的命令会改写两个源文件，编写本文时未执行。

```sh
pnpm exec prettier --write src/useMusicPlayer.ts src/musicPlaybackApi.ts
git diff --stat
git diff -- src/useMusicPlayer.ts src/musicPlaybackApi.ts
```

排版完成后再判断哪些逻辑值得提取。建议先看 `release()`、`startPlay()` 和音频事件监听器。保留 `generation` 对迟到结果的检查、`operations` 对创建请求的串行控制，以及 `releasing` 对旧会话停止的等待。若要提取事件绑定函数，另开行为重构提交，并在改动前添加回归用例。

### 2.3 播放行为验收

优先复用 [播放器测试](../frontend/scripts/music-playback.test.mjs) 和 [Playwright 用例](../frontend/e2e/quality.spec.ts)。发现覆盖缺口时单独补测试。

| 操作 | 必须保持的行为 |
| --- | --- |
| 快速从 A 切到 B，A 的创建请求迟到 | 释放 A 的会话，B 的音频和播放状态不被覆盖 |
| 准备音频时停止，随后收到成功响应 | 释放迟到会话，不启动音频 |
| 暂停后拖动进度，再切到文章页 | 定位后仍暂停，跨路由保留播放器、音量与队列 |
| 从 A、B、C 中移出正在播放的 B | B 正常结束后播放 C，指定下一首与系统媒体按键保持一致 |
| 试听片段结束或媒体加载失败 | 试听结束停止，错误状态允许重试，均不自动跳歌 |
| 移动端 390 px 宽度操作播放队列 | 按钮可触达，暂停状态与当前曲目显示一致 |

## 3. 后续批次

每批按用户操作划分，较大的 Vue 页面一次只处理一个。对已有格式检查的文件保持现状，避免重复排版。

| 批次 | 重点文件或范围 | 主要风险与验收 |
| --- | --- | --- |
| 1. 播放会话 | `useMusicPlayer.ts`、`musicPlaybackApi.ts` | 执行第 2 节的行为验收 |
| 2. 曲库与推荐 | `musicApi.ts`、`useMusicRecommendations.ts`、`usePlaylistStatus.ts` | 区分加载失败、空推荐和等待候选；跨日刷新不显示过期结果 |
| 3. 登录与编辑 | `authSession.ts`、`blogApi.ts`、`musicAdminApi.ts`，再按页处理管理视图 | 重登保留输入，409 冲突与 413 超限提示正确，后台轮询不覆盖编辑内容 |
| 4. 阅读与动效 | `BlogView.vue`、`ArticleView.vue`、`MusicView.vue` 及关联组件 | 核对模板空白、锚点和键盘导航；动效开启和减少动效两种模式分别检查 |
| 5. 工具与测试 | `scripts/` 下的测试、SEO 构建脚本及前端根目录配置 | 按 Node.js 运行环境选择规则，确认测试发现数量、构建产物与既有断言保持一致 |

Vue 文件沿用 Vue 外层解析器，TypeScript 解析器用于脚本块。先选一个小组件试跑，再扩大规则范围。`.mjs` 脚本采用适合 Node.js 的规则及全局变量声明。当前 [Playwright 配置](../frontend/playwright.config.ts) 默认减少动效，常规动画仍需单独验证。

## 4. 避免新文件漏检

### 短期沿用现有命令

首批直接扩展现有两个文件清单。检查新增路径同时进入 `pnpm run lint` 的输入范围和对应规则组。可用以下命令检查某个文件最终生效的规则。

```sh
pnpm exec eslint --print-config src/useMusicPlayer.ts
pnpm exec prettier --check src/useMusicPlayer.ts src/musicPlaybackApi.ts
```

查看输出中的 `@typescript-eslint/no-unused-vars` 是否达到 error，并确认基础 `no-unused-vars` 已关闭，避免重复报告。单独执行 `--print-config` 只能说明规则如何匹配，仍需确认 CI 的入口命令会选中该路径。

### 后续改为默认检查新增文件

当首批流程稳定后，建议采用“全目录发现文件，登记暂缓迁移的旧文件”的方式。保持 CI 的脚本名称不变。

1. **固定统计口径。** 以 Git 跟踪文件为 CI 基准，按目录、扩展名统计。前端根目录的 `vite.config.ts`、`playwright.config.ts`、`eslint.config.js` 单列并加入实际检查命令。排除依赖、构建输出与第三方包。
2. **分别维护格式与规则。** Prettier 对目标目录执行检查，按具体旧文件路径暂缓。ESLint 保留全目录基础规则，仅在额外规则组内排除暂缓文件。两份清单独立管理，防止跳过格式检查时一并跳过逻辑检查。
3. **限制例外。** 每个暂缓项记录文件、原因、后续批次。禁止用整个目录的通配符覆盖新文件。已经符合要求的文件直接纳入。重命名时核对新旧路径；每批完成后移除对应的暂缓条目。
4. **验证检查是否真的生效。** 在隔离分支新增一个含未使用变量的 TS 文件，以及一个仅有排版差异的 Vue 文件。分别确认 lint 与格式任务失败且输出具体路径。纠正后两项恢复通过，验证样例不进入正式交付。
5. **保持可追踪。** 每次 PR 记录各语言的文件总数、实际检查数和暂缓数。优先关注新增遗漏和暂缓数量，避免为提高百分比把 Node 脚本套入 TypeScript 专用规则。

## 5. 合并条件与回退

首批完成后，在 `frontend/` 依次执行以下检查。测试环境需已有项目依赖和 Playwright Chromium，且本机 5187 端口可用。

```sh
pnpm run lint
pnpm run format:check
pnpm run type-check
pnpm run test:music
pnpm run test:e2e
```

涉及博客行为时追加 `pnpm run test:blog`。涉及内容、SEO 或构建脚本时追加 `pnpm run test:content`、`pnpm run test:seo` 和 `pnpm run test:seo:build`。本地针对性验证后，继续执行现有 CI 全套检查。

- [ ] PR 说明列出文件范围、检查前后数字、规则修复原因和测试结果。
- [ ] 格式提交没有混入行为改动，未通过全局关闭规则或放宽断言消除错误。
- [ ] 新增文件自动受检，原有基础规则仍生效。该条从第 4 节的全目录方案启用后执行。
- [ ] 若出现回归，按提交定位并回退受影响的变更。规则误报仅在最小范围调整，记录复现用例及恢复条件。

本文只记录方案与基线。后续实施结果按批次补充提交号、验证环境、CI 链接和未验证范围。
