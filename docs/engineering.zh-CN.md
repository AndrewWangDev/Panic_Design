# Panic Design 工程设计说明

[产品首页](../README_zh.md) · [English](engineering.md) · [数据面源码](https://github.com/AndrewWangDev/Panic_Design_Gateway) · [Agent Skill](../public/SKILL.md)

实现基线：控制面 [`2b019e3`](https://github.com/AndrewWangDev/Panic_Design/tree/2b019e3c7d2e9a57fab8aa56925386725b292ff6)，数据面 [`a95a0e79`](https://github.com/AndrewWangDev/Panic_Design_Gateway/tree/a95a0e79bb33fd59785bd7c4a5dc6009bae2aaf3)。以下描述的是实现契约，不是生产 SLA 的测量结论。

## 1. 独立控制面与数据面

![Panic Design 系统架构](readme/architecture.svg)

控制面采用 Next.js / OpenNext、Auth.js、Prisma 及 Cloudflare Binding。通过校验的 AI AutoFill 请求使用 Workers AI 提出实验配置，不直接执行网络流量。用户审核结果后签发具有有效期的签名策略。Web、REST 和 MCP 共用令牌生命周期与配额模型。

数据面为 Hono Worker。调用方携带专用 Chaos JWT 传递策略；网关使用 HS256 校验签名，检查目标安全性与 D1 撤销状态，匹配请求范围，注入故障或代理请求。请求链路不需要同步调用控制面应用。两平面共享 D1 状态，不引入独立共识系统。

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
| 活跃令牌 | 按当前配额契约，每用户最多 5 个。 |

Web AutoFill 统一使用整数分钟；Web 签发接受规范化的 `ttlSeconds`，并校验与旧版小时字段的冲突。Agent 签发使用以小时为单位的 `customTtl`。非 latency 模式下，延迟专属字段不表示额外的网络故障。

源码：[`chaosParams.ts`](../src/lib/chaosParams.ts)、[`chaosTokens.ts`](../src/lib/services/chaosTokens.ts)、[`server.ts`](../src/lib/mcp/server.ts)。

### 故障注入语义

合成状态码故障不依赖真实源站发生故障。直接配置 `fault="444"` 与在 `fault="latency"` 中随机命中丢包分支，均停止向源站转发并返回空正文 HTTP 444。此设计有意保留显式响应：仅凭客户端观察，很难区分请求尚未抵达网关与网关主动静默丢弃请求。因此，超时或无响应在缺少独立审计证据时不能证明注入成功。

对于有效且符合范围的请求，`packetLoss=0` 从不选中丢包分支，`packetLoss=100` 总是选中，中间数值按概率决定，并不保证有限样本的实际比例与配置精确相等。未命中丢包时继续执行其他策略及上游处理，不保证上游一定返回 HTTP 200。审计记录区分直接故障 `injectedFault="444"` 与概率丢包 `injectedFault="latency", statusCode=444`。应通过令牌 ID、Ray ID、执行时间关联记录，而不是仅按故障类型 444 查询所有丢包事件。

在 latency 模式下，代理前增加采样得到的延迟。Uniform 在抖动边界内采样，Normal 使用以基础延迟为中心的 Box–Muller 采样，Spikes 以较低概率选取最大抖动分支。这些是应用请求链路的模拟行为，不是操作系统层流量整形。

响应内容变异作用于应用层正文：Empty Shell 替换为 JSON，Type Poisoning 修改兼容 JSON 值，Unexpected EOF 截断文本并附带说明标记。无正文响应仍无正文；压缩或过大的响应可能跳过变异。文本变异读取上限为 2 MiB。

源码：[数据面 `a95a0e79` 实现](https://github.com/AndrewWangDev/Panic_Design_Gateway/blob/a95a0e79bb33fd59785bd7c4a5dc6009bae2aaf3/src/index.ts)。

## 3. Agent 接口与审计关联

原生 MCP 使用无状态 Streamable HTTP，POST `/api/mcp`，通过 Bearer Developer API Key 认证，Accept 头需兼容 JSON 和事件流。提供六个工具、两个资源（`panic://specs/fault-matrix`、`panic://tokens/active`）及 `chaos_resilience_experiment` 提示模板。

MCP 或 REST 工具负责签发令牌，客户端通过 `X-Chaos-Token` 向网关发起独立的 HTTP 请求。MCP / REST 签发的令牌日志通常继承 `AGENT_API`，除非令牌使用其他来源；Agent 实验不应强制按 `DIRECT_DATA_PLANE` 过滤。按目标或故障类型查询，并关联 `tokenId`、`rayId` 与执行时间。日志为异步写入，首次查询未找到记录不能证明请求未执行。

## 4. 遥测与 LGPA

`W1` 是入口 PoP 的地理位置，不是用户 GPS；`W3` 是离线 GeoIP 数据库提供的近似目标 IP 坐标，在有有效数据时写入 Web 签发的令牌。探测接口优先使用有效网关遥测或令牌坐标，再回退到本地查询。表示未设置的网关哨兵值不是真实位置。CDN / Anycast IP 的地理坐标不等于物理源站位置，也无法证明实际服务请求的 PoP。

LGPA（Latency-Guided Proximity Arbitration，延迟引导的邻近仲裁）根据延迟比例，在有效端点之间插值计算模拟位置，并通过测地距离及方向逻辑从控制面的 15 个候选拓扑节点中进行仲裁。数据面较广的入口 PoP 查询表描述实际报告的入口节点，不代表更多 LGPA 模拟候选。

| 指标 | 含义及边界 |
| :--- | :--- |
| T1 | 通过差分遥测估计客户端到边缘的时延分量，不是硬件时钟同步后的单程实测。 |
| T2 | 代理报告的计算注入延迟，不是独立的墙钟时间测量。 |
| T3 | 围绕上游 `fetch()` 的计时，不包含完整流式正文的传输耗时。 |
| W2 | 模拟候选位置，不执行真实 Anycast 路由调整。 |

源码：[`lgpa.ts`](../src/lib/lgpa.ts)、[`chaosParams.ts`](../src/lib/chaosParams.ts)、[数据面实现](https://github.com/AndrewWangDev/Panic_Design_Gateway/blob/a95a0e79bb33fd59785bd7c4a5dc6009bae2aaf3/src/index.ts)。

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

全新 checkout 已包含 `public/geoip/` 下的生成数据。不要提交原始 MMDB。需要手动重新生成时，先独立下载 City Lite MMDB：

```bash
python -m pip install maxminddb
python scripts/build-geoip.py /path/to/dbip-city-lite.mmdb
```

检查生成资产，更新 [`public/geoip/LICENSE.txt`](../public/geoip/LICENSE.txt) 中的数据来源和版本，运行差分测试及回归检查，并在部署前验证 OpenNext 最终资产。当前通过上述手动流程更新数据快照。[DB-IP](https://db-ip.com/db/download/ip-to-city-lite) 数据另按 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 授权，与应用代码许可证分开。

## 5. 安全与剩余风险

| 领域 | 实现及边界 |
| :--- | :--- |
| 签名与生命周期 | 独立 Chaos 签名密钥（不是 Web 会话密钥）。检查签名、有效期及令牌/用户撤销状态。缺失密钥时拒绝操作；缺失、无效或已撤销的令牌被拒绝。 |
| 目标地址 | 控制面预检及数据面目标/DNS 安全检查覆盖私有和敏感地址。Workers fetch 不提供套接字级 IP 固定能力，DNS 检查与实际使用之间的边界仍存在。 |
| 流量范围 | 不受支持或未命中的范围条件不构成授权绕过：策略与目标检查仍先于注入匹配。未命中时不执行所选注入，继续转发。 |
| 代理安全 | 转发前移除内部实验凭证，不自动跟随重定向，移除逐跳响应头，防止凭证反射并应用防御性响应头。 |

仅对明确授权系统执行低频、有界实验。不要在 README、Issue 或录像中泄露 Developer API Key、JWT、签名 URL 或用户身份。项目不保证上游 DNS、TLS 或响应时延具有确定性；不声称拥有合规认证或全球性能/可用性 SLA。

### 令牌撤销

每个 Gateway isolate 可以复用未满 5 秒的 D1 撤销记录，缓存达到 5 秒后，下一次请求会重新读取 D1。仅当读取失败时才可复用未满 60 秒的缓存记录。读取失败且无可用缓存时，Gateway 拒绝请求并返回 HTTP 503。令牌已撤销、签名盐不匹配或令牌记录缺失时返回 HTTP 401。

按快速体验验证撤销时，待标称缓存窗口过去并确认 D1 可用，再次请求网关并检查 HTTP 401。D1 读取失败时，isolate 可能在回退窗口内继续使用缓存中尚未撤销的记录。

### 审计日志保留

Gateway 异步写入审计事件。定时清理面向超过 180 天的日志，每次最多处理 10 批，每批最多 500 行。无法解析时间戳的记录保留。应用数据库迁移并配置 Gateway Cron Trigger 后启用清理。Gateway 示例配置为 UTC `17 3 * * *`（每日 03:17）。可在 Wrangler 中配置清理计划，保留天数和批量上限由定时处理器采用默认值。

## 6. 工程验证与开发

### OpenNext 部署与开发

使用项目的绑定配置构建并运行本地 Cloudflare Worker 预览。

```bash
npx opennextjs-cloudflare build
npx opennextjs-cloudflare preview
```

用该预览验证 Cloudflare `ASSETS` Binding，并检查构建产物中的 `.open-next/assets/geoip/`。独立运行的 Next.js 服务可能不提供该绑定。

### CI 结果

在控制面仓库运行 `npm run lint`、`npm test` 和 `npm run build`。

- 控制面 [`8bbc82d` 的 CI](https://github.com/AndrewWangDev/Panic_Design/actions/runs/47328226685) 通过了 Lint、14 个文件中的 156 项测试（含 11 项离线 GeoIP 用例）以及生产构建。
- 数据面 [`c928f47` 的 CI](https://github.com/AndrewWangDev/Panic_Design_Gateway/actions/runs/47329829887) 通过了类型检查和全部 50 项测试。

### GeoIP 与地图验收

以下记录来自 `2b019e3` 的 2026 年 12 月 GeoIP 发布。

- 检查了全部 1,639 个 GeoIP 分片的区间结构，并用原始 MMDB 对照了 7,515 个 IPv4 和 21,763 个 IPv6 样本，覆盖区间边界及缺失数据，查询结果全部一致。OpenNext 产物中的 1,641 个 GeoIP 文件与源码资产逐字节一致。
- 在本地 OpenNext 预览中运行了 RUN 和 AI What-if。登录、Turnstile、Gateway 和 Workers AI 使用测试替身。两个流程均显示 W3 及两段 LGPA 路径。
- 生产控制台和抽查的两份分片均返回 HTTP 200，`v4-68.bin` 与 `v6-2a09.bin` 的 SHA-256 均与发布产物一致。

生产验收记录实际部署版本、授权目标、令牌提示标识、请求关联 ID、真实 HTTP 状态及撤销结果。延迟模式与独立 0ms 网关基线对比，不仅依赖直连源站或计算得到的 T2。

[历史 README 快照](https://github.com/AndrewWangDev/Panic_Design/blob/7893b352ddbe472d13526c1d8d00d4bb993f57b0/README.md)仅用于历史参考，其中旧版传输层与延迟表述不作为当前实现保证。
