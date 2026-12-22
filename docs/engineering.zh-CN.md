# Panic Design 工程设计说明

[产品首页](../README_zh.md) · [English](engineering.md) · [数据面源码](https://github.com/AndrewWangDev/Panic_Design_Gateway) · [Agent Skill](../public/SKILL.md)

本页说明[控制面源码](../src)与 [Gateway 请求处理实现](https://github.com/AndrewWangDev/Panic_Design_Gateway/blob/main/src/index.ts)的契约。[工程验证与开发](#6-工程验证与开发)记录 CI 和发布验收结果。

## 1. 独立控制面与数据面

![Panic Design 系统架构](readme/architecture.svg)

控制面采用 Next.js / OpenNext、Auth.js、Prisma 及 Cloudflare Binding。通过校验的 AI AutoFill 请求调用 Workers AI 生成候选实验参数供用户审核确认，随后由用户签发带有有效期的签名策略。Web、REST 和 MCP 共用同一套令牌生命周期与配额模型。

数据面为独立的 Hono Worker。调用方携带专用 Chaos JWT 传递策略；网关通过 HS256 校验签名、检查目标安全性与共享 D1 撤销状态、匹配请求范围，并执行故障注入或代理转发，热路径无需同步调用控制面应用。

## 2. 实验参数与 API 契约

| 字段 | 契约 |
| :--- | :--- |
| `targetHost` | 获得授权的公开目标主机；网关根据令牌内目标和请求路径构造上游 URL。 |
| `fault` | `latency`、`502`、`504`、`429`、`444` |
| Latency / jitter | 均为 0–10,000 ms；latency 模式下抖动不得超过基础延迟。 |
| `packetLoss` | latency 模式下每个符合条件的请求被选中并返回空正文 HTTP 444 的概率，0–100%。 |
| `distribution` | `Uniform`、`Normal`、`Spikes` |
| `mutilationStrategy` | `None`、`Unexpected EOF`、`Type Poisoning`、`Empty Shell` |
| Web TTL | 3–10,080 分钟，规范化为 180–604,800 整数秒。 |
| Agent TTL | `customTtl` 为 0.05–2 小时，默认 0.25 小时。 |
| 活跃令牌 | 每账号最多 5 个并发活跃令牌。 |
| 账户配额 | 每小时 30 次、每日 100 次（UTC 窗口）的共享账户调用配额，覆盖 Web/REST/MCP 令牌签发、Dashboard RUN 探测、AI What-if 与 AI AutoFill。 |

Web AutoFill 统一使用整数分钟；Web 签发接受规范化的 `ttlSeconds`，并校验与旧版小时字段的冲突。Agent 签发使用以小时为单位的 `customTtl`。非 latency 模式下，延迟专属字段不表示额外的网络故障。

源码：[`chaosParams.ts`](../src/lib/chaosParams.ts)、[`chaosTokens.ts`](../src/lib/services/chaosTokens.ts)、[`server.ts`](../src/lib/mcp/server.ts)。

### 故障注入语义

合成状态码故障不依赖真实源站发生故障。直接配置 `fault="444"` 与在 `fault="latency"` 中随机命中丢包分支，均停止向源站转发并返回空正文 HTTP 444。此设计有意保留显式响应：仅凭客户端观察，很难区分请求尚未抵达网关与网关主动静默丢弃请求。因此，超时或无响应在缺少独立审计证据时不能证明注入成功。

对于有效且符合范围的请求，`packetLoss=0` 从不选中丢包分支，`packetLoss=100` 总是选中，中间数值按概率决定，并不保证有限样本的实际比例与配置精确相等。未命中丢包时继续执行其他策略及上游处理，不保证上游一定返回 HTTP 200。

网关在清除上游可能携带的 `x-panic-*` / `X-Chaos-*` 保留响应头后，统一输出权威的 `X-Chaos-Executed-Fault` 响应头，并在 `ChaosLog.injectedFault` 中按确定性 6 级优先级记录完全一致的实际执行结果：
1. 范围不匹配（`failOpenMode`）：`PASSTHROUGH_UPSTREAM_ERROR`（上游 `fetch()` 失败）或 `PASSTHROUGH`；
2. 网关短路合成故障：`502`、`504`、`429`、`444`（直接 444 模式）或 `DROP_444`（概率 `packetLoss` 命中，`statusCode=444`）；
3. 生效策略下的上游 `fetch()` 通信失败：`UPSTREAM_ERROR`（`statusCode=502`；网关内部处理异常返回 HTTP 500，不记为 `UPSTREAM_ERROR`）；
4. 实际完成正文变异：`MUTATION:Empty Shell`、`MUTATION:Unexpected EOF` 或 `MUTATION:Type Poisoning`（`latencyMs` 同步保留同请求注入延迟）；
5. 纯延迟注入（`latencyMs > 0`）：`latency`；
6. 策略生效但未实际触发故障：`NO_FAULT_TRIGGERED`。

在 latency 模式下，代理前增加采样得到的延迟。Uniform 在抖动边界内采样，Normal 使用以基础延迟为中心的 Box–Muller 采样，Spikes 以 5% 概率选取最大抖动分支。这些策略在 HTTP 请求链路模拟网络降级。

响应内容变异作用于应用层正文：Empty Shell 替换为 JSON；Type Poisoning 转换根节点、数组与嵌套对象中的数字与布尔 JSON 值（使用无原型对象属性定义安全保留 `__proto__` 等特殊属性名）；Unexpected EOF 截断非空文本并附带说明标记，对空正文跳过而不标记变异成功。无正文响应保持原样。Unexpected EOF 和 Type Poisoning 跳过压缩正文以及超过 2 MiB 读取上限的正文。详见[响应变异规范](https://github.com/AndrewWangDev/Panic_Design_Gateway/blob/main/docs/engineering.zh-CN.md#响应变异)。

源码：[Gateway 请求处理实现](https://github.com/AndrewWangDev/Panic_Design_Gateway/blob/main/src/index.ts)。

## 3. Agent 接口与审计关联

原生 MCP 使用无状态 Streamable HTTP，POST `/api/mcp`，通过 Bearer Developer API Key 认证，Accept 头需兼容 JSON 和事件流。提供六个工具、两个资源（`panic://specs/fault-matrix`、`panic://tokens/active`）及 `chaos_resilience_experiment` 提示模板。

通过 MCP 或 REST 签发令牌后，客户端使用 `X-Chaos-Token` 向 Gateway 发起独立请求。MCP/REST 令牌携带 `source="AGENT_API"`，Web 控制台令牌携带 `source="WEB_DASHBOARD"`（不含 `source` 的旧版令牌回退记为 `DIRECT_DATA_PLANE`）。检查 `X-Chaos-Executed-Fault` 响应头，并用 `tokenId`、`rayId`、`executedAt` 和 `statusCode` 将响应与审计事件关联。审计汇总将实际执行故障计数 `totalInjections` / `todayInjections`（剔除 `TOKEN_MINTED`、`TOKEN_REVOKED`、`PASSTHROUGH`、`PASSTHROUGH_UPSTREAM_ERROR`、`UPSTREAM_ERROR` 和 `NO_FAULT_TRIGGERED`）与总审计事件数 `totalAuditEvents` 区分；`faultCounts` 在最近 500 条事件窗口内按实际执行故障维度统计（复合延迟+变异同时计入对应变异策略与 `latency`，绝不根据 `Token.config` 推测）。查询筛选支持分页（`page`、`limit`）以及精确与分组两种口径：`?fault=DROP_444`（概率丢包命中）、`?fault=444`（直接 444 注入）以及 `?fault=502`、`?fault=504`、`?fault=429` 按 `injectedFault` 精确匹配；`?fault=latency` 组合筛选覆盖完整 latency 策略族（`latency`、`DROP_444`、`MUTATION:*`、`NO_FAULT_TRIGGERED`、`UPSTREAM_ERROR`），`?fault=PASSTHROUGH` 组合筛选覆盖 `PASSTHROUGH` 与 `PASSTHROUGH_UPSTREAM_ERROR`。Gateway 异步写入符合条件的事件，每个 isolate 中每枚令牌每秒最多五条。可轮询查询，缺少记录时结论不确定。写入可能失败，兼容旧数据库的写入可能省略新版关联字段。

## 4. 遥测与 LGPA

`W1` 是 Gateway 报告的入口 PoP 位置。`W3` 是离线 GeoIP 提供的近似目标 IP 坐标，有效时会写入 Web 签发的令牌。探测接口优先使用有效网关遥测或令牌坐标，再回退到本地查询。对于 CDN 和 Anycast 地址，应将 `W3` 视为该 IP 的地理位置估计。

LGPA（Latency-Guided Proximity Arbitration，延迟引导的邻近仲裁）按延迟比例在有效端点之间插值，再以测地距离和方向从控制面的 15 个模拟候选节点中选择节点。数据面的入口查询表用于定位 Cloudflare 报告的入口 PoP。

| 指标 | 含义及边界 |
| :--- | :--- |
| T1 | 通过差分遥测估计客户端到边缘的时延分量。 |
| T2 | 代理报告的计算注入延迟（策略模型输出，非独立端到端墙钟测量）。 |
| T3 | 从开始上游 `fetch()` 到其返回响应时的耗时。 |
| W2 | 模拟拓扑中的候选节点位置（用于路径可视化建模，而非真实 Anycast 路由调度）。 |

源码：[`lgpa.ts`](../src/lib/lgpa.ts)、[`chaosParams.ts`](../src/lib/chaosParams.ts)、[数据面实现](https://github.com/AndrewWangDev/Panic_Design_Gateway/blob/main/src/index.ts)。

### 离线 GeoIP 查询

DB-IP City Lite（2026 年 12 月）由 [`scripts/build-geoip.py`](../scripts/build-geoip.py) 预处理。生成器保留闭区间地址范围及经纬度，合并相邻同坐标区间，在前缀边界处切分，采用网络字节序二进制记录并 gzip 压缩。`prefixes.json` 标识超过 2 MiB 解压后生成目标、需要递归细分的前缀。

运行时 [`resolveGeoCoordinates()`](../src/lib/security.ts) 校验 IP，根据规范化地址选择对应分片，通过 `getCloudflareContext().env.ASSETS.fetch()` 读取，解压后二分查找。有效坐标缓存 24 小时，单 isolate 最多 1,000 条。分片缺失、数据损坏或坐标无效时返回 `null`；LGPA 原有端点校验跳过插值并重置旧基线。无需第三方实时 GeoIP API 或新增运行时依赖。Web RUN 与 AI What-if 共用遥测基线，后者可应用假设性覆盖值。

| 资产清单（`2b019e3`） | 数值 |
| :--- | :--- |
| IPv4 / IPv6 分片 | 221 / 1,418 |
| 压缩分片总量 | 68,844,773 字节（65.66 MiB） |
| 最大压缩分片 | 554,003 字节 |
| 递归细分前缀 | 80 |
| 回归参考 | `104.21.59.19` → `[-74.1724, 40.7357]` |

全新 checkout 已包含 `public/geoip/` 下的生成数据以及 `metadata.json` 与 `LICENSE.txt`。不要提交原始 `.mmdb` 或 `.mmdb.gz` 归档。月度更新由 [`.github/workflows/update-geoip.yml`](../.github/workflows/update-geoip.yml) 自动化（支持按月定时执行与 `workflow_dispatch` 手动触发），通过 [`scripts/update-geoip.py`](../scripts/update-geoip.py) 在白名单 HTTPS 重定向链内下载最新 DB-IP City Lite 归档、限制解压体积并对解压后的 `.mmdb` 执行官方 SHA-1 / MD5 校验（缺失校验值时默认 Fail-Closed，仅显式 CLI 开关允许历史调试）；随后调用 [`scripts/build-geoip.py`](../scripts/build-geoip.py) 在隔离暂存目录重建分片，并通过 [`scripts/verify-geoip.py`](../scripts/verify-geoip.py) 完成完整性、IPv4/IPv6 覆盖率、Cloudflare 资产限额及 MMDB 差分校验。任一步失败均保留现有数据；全部通过且资产变化时发起可审查 Pull Request（不自动合并或部署），已部署 Worker 使用随构建打包的分片。

需要手动重新生成或校验时：

```bash
python -m pip install maxminddb
python scripts/build-geoip.py /path/to/dbip-city-lite.mmdb
python scripts/verify-geoip.py --mmdb /path/to/dbip-city-lite.mmdb --check-attribution
```

检查生成资产，保持 [`public/geoip/LICENSE.txt`](../public/geoip/LICENSE.txt) 与 [`public/geoip/metadata.json`](../public/geoip/metadata.json) 中的数据来源和版本一致，确保 PR 通过 CI 门禁，并在部署前验证 OpenNext 最终资产。[DB-IP](https://db-ip.com/db/download/ip-to-city-lite) 数据另按 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 授权，与应用代码许可证分开。

### 地图资产署名

底图使用 `world-atlas@2.0.2` 的 `countries-110m.json`，以 `public/world-110m.json` 文件名原样发布。拓扑数据源自 Natural Earth 的公有领域数据。[随附声明](../public/world-110m.LICENSE.txt)保留 World Atlas 的 ISC 授权及来源信息。

### AI 模型署名

Built with Llama. AI-assisted capabilities use Meta Llama 4 Scout via Cloudflare Workers AI.（AI 辅助功能通过 Cloudflare Workers AI 调用 Meta Llama 4 Scout。）

## 5. 安全与剩余风险

| 领域 | 实现及边界 |
| :--- | :--- |
| 签名与生命周期 | 独立 Chaos 签名密钥（不是 Web 会话密钥）。检查签名、有效期及令牌/用户撤销状态。缺失密钥时拒绝操作；缺失、无效或已撤销的令牌被拒绝。 |
| 目标地址 | 控制面预检及数据面目标/DNS 安全检查覆盖私有与敏感地址、官方网关域名、自托管网关实际入站域名及配置的自身域名别名（`DATA_PLANE_URL`、`GATEWAY_SELF_HOSTS`、`CONTROL_PLANE_URL`）。Workers fetch 不提供套接字级 IP 固定能力，DNS 检查与实际使用之间的边界仍存在。 |
| 流量范围 | 鉴权与目标安全检查始终先于范围匹配执行；通过校验但未命中配置范围的请求跳过所选故障并正常透传上游。 |
| 代理安全 | 转发前移除内部实验凭证，不自动跟随重定向，移除逐跳响应头，防止凭证反射并应用防御性响应头。 |

仅对明确授权系统执行低频、有界实验。发布示例、Issue 或录像前，请遮盖 Developer API Key、JWT、签名 URL 和个人数据。

### 令牌撤销

每个 Gateway isolate 可以复用未满 5 秒的 D1 撤销记录，缓存达到 5 秒后，下一次请求会重新读取 D1。仅当读取失败时才可复用未满 60 秒的缓存记录。读取失败且无可用缓存时，Gateway 拒绝请求并返回 HTTP 503。令牌已撤销、账户已删除（`githubId IS NULL`）、签名盐不匹配或令牌记录缺失时返回 HTTP 401。

按快速体验验证撤销时，待标称缓存窗口过去并确认 D1 可用，再次请求网关并检查 HTTP 401。D1 读取失败时，isolate 可能在回退窗口内继续使用缓存中尚未撤销的记录。

### 审计日志保留

Gateway 异步写入审计事件。定时清理面向超过 180 天的日志，每次最多处理 10 批，每批最多 500 行。无法解析时间戳的记录保留。应用数据库迁移并配置 Gateway Cron Trigger 后启用清理。Gateway 示例配置为 UTC `17 3 * * *`（每日 03:17）。可在 Wrangler 中配置清理计划，保留天数和批量上限由定时处理器采用默认值。

## 6. 工程验证与开发

### OpenNext 部署与开发

先生成 Prisma Client 并在共享持久化目录应用本地 D1 迁移，再使用项目的绑定配置构建并运行本地 Cloudflare Worker 预览：

```bash
npx prisma generate
npx wrangler d1 migrations apply DB --local --persist-to ../.panic-d1-state
npx opennextjs-cloudflare build
npx opennextjs-cloudflare preview -- --persist-to ../.panic-d1-state --port 8787
```

在本地同时联调控制面与独立数据面网关时，请确保两个仓库 `wrangler.toml` 中的 `database_name` 与 `database_id` 完全一致，数据面启动时传入相同的 `--persist-to ../.panic-d1-state`（例如 `npx wrangler dev --persist-to ../.panic-d1-state --port 8788`）与一致的 `CHAOS_JWT_SECRET`，并在控制面 `.dev.vars` 中设置 `DATA_PLANE_URL="http://127.0.0.1:8788"`。

Next.js 本地开发（`npm run dev`）读取 `.env` / `.env.local`（不运行于 Cloudflare Worker 运行时），Wrangler 与 OpenNext 预览读取 `.dev.vars` 与 `wrangler.toml`，生产部署（`npm run deploy`）应用 `--remote` 远程迁移与 Cloudflare Worker Secrets。未配置 `DATA_PLANE_URL` 时默认使用 `https://gateway.andrewwangdev.com`；若显式配置了非法地址，Web RUN、令牌签发、REST 示例及 MCP 接口均 Fail-Closed 报错，不会静默将令牌发往官方网关。使用 OpenNext 预览验证 Cloudflare `ASSETS` Binding 并检查 `.open-next/assets/geoip/`；独立 Next.js 服务可能不提供该绑定。

### 数据库迁移与 D1 一致性

- 共享 D1 迁移文件位于控制面仓库 [`prisma/migrations/`](../prisma/migrations)，支持在新 D1 数据库上从 `0001`–`0005` 全量初始化；不支持从仅含 `0001` 且已有用户数据的早期版本原地升级。
- 多语句账户写操作（删除账户、全部撤销令牌、级联轮换 API Key）通过 Cloudflare D1 原生 `DB.batch([...])` 原子执行，确保用户状态与令牌状态同成同败。
- 活跃令牌判定（账户有效 + 未撤销 + 未过期 + `issuedWithSalt === User.jwtSalt`）在 Web、REST、MCP 列表、用户统计、剩余槽位、签发前置校验与网关校验之间保持一致。
- 账户调用配额（UTC 每小时 30 次 / 每日 100 次）与活跃令牌并发槽位上限（`<= 5`）均使用基于 D1 数据库 UTC 时钟的单语句原子 SQL 校验，对并发签发与账户删除、全局盐值轮换、API Key 凭证世代变更提供线性化边界，退款严格绑定原始扣减窗口。

### 控制台客户端行为

- [审计日志轮询](../src/lib/auditLogsPoller.ts)在上一次请求完成后间隔 6 秒安排下一次刷新，对目标主机搜索输入做防抖处理，并在标签页切回可见时保留进行中的请求。
- 控制台与[智能体技能弹窗](../src/components/AgentSkillModal.tsx)中的剪贴板操作仅在浏览器确认写入成功后显示已复制反馈，新的复制尝试会取代此前状态。

### CI 结果

在控制面检出目录运行完整本地验证套件：

```bash
npx prisma generate
npm run lint
npx tsc --noEmit
npm test
python -m unittest tests/test_geoip_scripts.py
```

- 控制面（最近一次已发布 `main` CI）：[`db867c8` 的 CI](https://github.com/AndrewWangDev/Panic_Design/actions/runs/51000181205) 通过了 Lint、20 个文件中的 246 项 Vitest 测试及生产构建。
- 数据面（最近一次已发布 `main` CI）：[`ed63284` 的 CI](https://github.com/AndrewWangDev/Panic_Design_Gateway/actions/runs/50005877125) 通过了类型检查和 3 个文件中的 56 项 Vitest 测试。

### GeoIP 与地图验收

以下记录来自 `2b019e3` 的 2026 年 12 月 GeoIP 发布。

- 检查了全部 1,639 个 GeoIP 分片的区间结构，并用原始 MMDB 对照了 7,515 个 IPv4 和 21,763 个 IPv6 样本，覆盖区间边界及缺失数据，查询结果全部一致。OpenNext 产物中的 1,641 个 GeoIP 文件与源码资产逐字节一致。
- 在本地 OpenNext 预览中运行了 RUN 和 AI What-if。登录、Turnstile、Gateway 和 Workers AI 使用测试替身。两个流程均显示 W3 及两段 LGPA 路径。
- 生产控制台和抽查的两份分片均返回 HTTP 200，`v4-68.bin` 与 `v6-2a09.bin` 的 SHA-256 均与发布产物一致。

生产验收记录实际部署版本、授权目标、令牌提示标识、请求关联 ID、真实 HTTP 状态及撤销结果。延迟模式与独立 0ms 网关基线对比，不仅依赖直连源站或计算得到的 T2。
