<div align="center">
  <a href="https://panic.andrewwangdev.com"><img src="docs/readme/hero.svg" alt="panic.design — 注入故障，观测结果，撤销实验" width="100%" /></a>
  <h1>用可控故障，验证系统韧性。</h1>
  <p><strong>面向 HTTP 客户端、API 服务与 AI Agent 的边缘原生混沌工程平台。</strong></p>
  <p>定义实验，将指定请求送入边缘网关，验证故障结果，随时撤销实验令牌。</p>
  <p>
    <a href="https://panic.andrewwangdev.com"><strong>打开在线控制台</strong></a> ·
    <a href="#快速体验">快速体验</a> ·
    <a href="#接入你的-agent">MCP &amp; Skill</a> ·
    <a href="https://panic.andrewwangdev.com/docs">API 文档</a> ·
    <a href="README.md">English</a>
  </p>
  <a href="https://github.com/AndrewWangDev/Panic_Design/actions/workflows/ci.yml"><img alt="控制面 CI" src="https://github.com/AndrewWangDev/Panic_Design/actions/workflows/ci.yml/badge.svg?branch=main" /></a>
  <a href="https://github.com/AndrewWangDev/Panic_Design_Gateway/actions/workflows/ci.yml"><img alt="数据面 CI" src="https://github.com/AndrewWangDev/Panic_Design_Gateway/actions/workflows/ci.yml/badge.svg?branch=main" /></a>
  <a href="LICENSE"><img alt="MIT" src="https://img.shields.io/badge/license-MIT-64748b?style=flat-square" /></a>
  <img alt="Cloudflare Workers" src="https://img.shields.io/badge/edge-Cloudflare_Workers-F38020?style=flat-square&amp;logo=cloudflare&amp;logoColor=white" />
</div>

Panic Design 是一套支持自主部署的混沌工程平台，用于验证客户端重试、超时、熔断及响应校验机制。通过签发具有有效期的签名实验策略，将选定的 HTTP 请求送入独立边缘网关执行故障注入。**无需在被测服务中安装故障注入 Agent 或 SDK。**

与主机级混沌工程工具不同，Panic Design 聚焦 HTTP 请求链路：通过延迟、抖动和可观测丢包信号模拟 L4 风格的网络退化，在代理层执行 L7 状态码故障和响应内容变异。未经过网关的请求不受实验影响。

## 为什么选择 Panic Design？

| 设计原则 | 带来的价值 |
| :--- | :--- |
| **实验边界可控** | 目标、故障策略、作用范围与有效期封装于签名令牌；从小范围开始，结束后撤销令牌。 |
| **故障结果可观测** | 检查真实网关响应、请求关联标识及审计事件；独立查看 LGPA 模型拓扑与 AI What-if 假设结果。 |
| **适配开发者工作流** | 支持网页控制台、原生 MCP、Agent Skill 和 REST，无须在授权源站中安装软件。 |
| **边缘执行独立** | 数据面校验签名策略与共享撤销状态，每次请求无须同步调用控制面应用。 |

## 支持的实验场景

| 能力 | 故障与策略 | 验证重点 |
| :--- | :--- | :--- |
| HTTP 故障注入 | 合成 `429`、`502`、`504`、`444` | 重试、熔断、错误处理 |
| 延迟与抖动 | 可配置延迟；Uniform、Normal、Spikes | 超时预算、请求取消 |
| 可观测丢包模拟 | latency 模式按概率返回空正文 HTTP `444` | 故障归因、重试行为 |
| 响应内容变异 | Unexpected EOF、Type Poisoning、Empty Shell | 异常、不完整或非预期数据的处理 |
| 流量范围控制 | Global 或受支持的请求元数据过滤 | 对比命中与未命中故障策略的请求 |

> [!NOTE]
> **为什么使用 HTTP 444？** 如果网关直接静默丢弃请求，客户端将难以区分网关主动注入的故障、请求尚未抵达网关，或回程链路失败。在 latency 模式下，`packetLoss` 指定每个符合条件的 HTTP 请求的模拟丢包概率。命中时，网关停止向源站转发并返回空正文 HTTP 444。直接配置 `fault="444"` 则是独立的确定性故障策略。单纯超时并不能证明故障注入成功，须结合响应与对应审计事件验证。这是 HTTP 链路上的丢包模拟，不是实际 TCP 数据包丢弃。

## 快速体验

### 1. 配置实验

打开[在线控制台](https://panic.andrewwangdev.com)，使用 GitHub 登录。选择经过授权的 HTTPS 源站，设置 Global 范围及 `502` 故障，签发短时令牌。也可使用 **AI AutoFill** 根据自然语言生成实验参数，审核后再签发令牌。

### 2. 注入并观测

在 Shell 中安全设置 `PANIC_TOKEN` 为签发的 Chaos JWT，然后向授权源站存在的只读路径发送请求：

```bash
curl -i -H "X-Chaos-Token: $PANIC_TOKEN" \
  "https://gateway.andrewwangdev.com/health"
```

当请求有效且命中 502 策略时，预期返回合成 HTTP `502`。与直接访问源站的健康基线对比，检查 `x-panic-*` 响应头、审计记录及 RUN 可视化。通过 **AI What-if** 探索假设场景；预测结果不等同于真实故障注入证据。

### 3. 撤销实验

在控制台撤销实验令牌。经过标称缓存窗口后，在撤销状态可用的条件下验证再次请求被 `401` 拒绝，并检查直接访问源站的基线仍然正常。不要公开完整 JWT 或开发者凭证。

[打开在线控制台 →](https://panic.andrewwangdev.com)

## 接入你的 Agent

统一令牌生命周期，三种接入入口：

| 接口 | 适用场景 | 开始使用 |
| :--- | :--- | :--- |
| Web 控制台 | 可视化探索、AI 辅助配置、审计与撤销 | [在线控制台](https://panic.andrewwangdev.com) |
| 原生 MCP | 工具发现与 Agent 驱动的实验编排 | [MCP 接入](#原生-mcp) |
| REST & Agent Skill | 脚本自动化与兼容的编程 Agent | [Skill 指南](public/SKILL.md) · [API 文档](https://panic.andrewwangdev.com/docs) |

### 原生 MCP

在控制台创建 Developer API Key，配置支持认证 Streamable HTTP 的客户端：

| 设置 | 值 |
| :--- | :--- |
| URL | `https://panic.andrewwangdev.com/api/mcp` |
| 传输 | Stateless Streamable HTTP |
| Authorization | `Bearer <developer-api-key>` |
| Accept | `application/json, text/event-stream` |

服务提供 **6 个工具、2 个资源、1 个实验提示模板**：配额查询、令牌列表与签发、审计查询、单个及全部令牌撤销，以及 `chaos_resilience_experiment`。MCP 负责策略管理；真正执行实验时，客户端仍需通过网关发起独立 HTTP 请求。

<details>
<summary>查看 MCP 工具名称</summary>

| 工具 | 用途 |
| :--- | :--- |
| `panic_get_quota_status` | 检查剩余配额与活跃槽位 |
| `panic_list_chaos_tokens` | 查看令牌记录 |
| `panic_mint_chaos_token` | 创建实验策略 |
| `panic_query_audit_logs` | 查询关联执行事件 |
| `panic_revoke_chaos_token` | 撤销指定实验 |
| `panic_revoke_all_chaos_tokens` | 撤销账户全部令牌 |

</details>

### REST 与 Agent Skill

加载[已发布的 Skill](https://panic.andrewwangdev.com/SKILL.md)，或直接调用 REST API。Developer API Key 用于控制面身份认证；签发的 Chaos JWT 用于网关流量认证，两者不可混用。

<details>
<summary>查看 REST 签发示例与接口</summary>

向 `/api/v1/chaos/tokens` 发送 POST，携带 `Authorization: Bearer <developer-api-key>` 与 JSON 策略。目标域名请替换为自己有权测试的公开源站：

```json
{
  "targetHost": "api.example.com",
  "fault": "latency",
  "latency": 800,
  "jitter": 0,
  "packetLoss": 0,
  "mutilationStrategy": "None",
  "customTtl": 0.25
}
```

`customTtl` 以小时为单位（`0.25` = 15 分钟）。签发响应包含 `tokenId` 与 `jwtToken`，应将 API Key 和 JWT 分开保管。

| 方法 | 接口 | 操作 |
| :--- | :--- | :--- |
| POST | `/api/v1/chaos/tokens` | 签发 |
| GET | `/api/v1/chaos/tokens` | 列表 |
| DELETE | `/api/v1/chaos/tokens/:id` | 撤销指定令牌 |
| GET | `/api/user/stats` | 检查配额 |

</details>

Agent 实验应通过 `tokenId`、`rayId` 和执行时间关联实际 HTTP 响应与审计事件。数据面日志继承令牌签发来源（如 `AGENT_API`），并非所有网关执行记录都属于 `DIRECT_DATA_PLANE`。

## 系统架构

![Panic Design 控制面与独立数据面](docs/readme/architecture.svg)

| 平面 | 职责 | 技术栈 |
| :--- | :--- | :--- |
| **控制面**（本仓库） | 身份认证、AI 配置、策略校验、令牌生命周期、配额、审计 UI、REST、MCP | Next.js 16 · OpenNext · Auth.js · Prisma · D1 · Workers AI |
| **[数据面](https://github.com/AndrewWangDev/Panic_Design_Gateway)** | 令牌校验、目的地址安全检查、范围匹配、故障注入、代理与异步审计写入 | Hono · Cloudflare Workers · D1 |

### 不止于响应码：观测链路

LGPA（Latency-Guided Proximity Arbitration，延迟引导的邻近仲裁）结合 W1 入口 PoP、W3 目标 IP 坐标及延迟比例，基于 15 个候选节点构建 W2 模拟位置。该模型不改变真实 Anycast 路由；实际响应头和审计事件与推演地理拓扑分别解释。

**离线 GeoIP，内置于控制面。** W3 采用 DB-IP City Lite，将 IPv4 / IPv6 前缀数据分片并进行 gzip 压缩。复用 Workers 的 `ASSETS` Binding 按需读取单个分片、二分查找并缓存有效坐标。运行时不依赖第三方 GeoIP API 或 API Key；坐标缺失时保留未知状态，不进行 LGPA 插值。CDN / Anycast IP 的坐标为近似估计，不能确定源站实际物理位置。

[阅读工程设计说明 →](docs/engineering.zh-CN.md) · [GeoIP 数据署名](public/geoip/LICENSE.txt)

## 为可控实验而设计

- 独立 HS256 签名密钥、有效期、配额与撤销检查，开发者凭证和实验令牌分离。
- 转发前执行目的地址预检与 DNS 安全检查；Workers `fetch()` 不提供套接字级 IP 固定能力，DNS 检查到实际使用之间仍存在平台边界。
- 标称 5 秒撤销缓存，仅在 D1 读取失败时可使用未满 60 秒的缓存状态。上述值为实现配置，而非全球撤销延迟 SLA。
- 异步审计写入及有界的 180 天保留策略，实际执行依赖部署中的数据库迁移与 Cron 配置。

仅测试自有或获得明确授权的系统。本项目是受控 HTTP 实验代理，不是主机级网络故障注入工具。

## 自主部署

需要 Node.js 22.12+、Cloudflare Workers、D1、Workers AI、GitHub OAuth 和 Turnstile。控制面、数据面独立部署，共享 D1 数据库及专用 `CHAOS_JWT_SECRET`。

```bash
git clone https://github.com/AndrewWangDev/Panic_Design.git
cd Panic_Design
npm ci
cp wrangler.example.toml wrangler.toml
```

配置资源、Binding、密钥并应用 D1 迁移。对于本地开发，使用 `.dev.vars` 并执行 `npx wrangler d1 migrations apply DB --local`。完成对应环境配置后执行 `npm run dev` 或 `npm run deploy`。使用 OpenNext / Workers 预览验证 GeoIP 的 `ASSETS` 行为；普通 Next.js 服务器可能不提供该 Binding。生成好的 GeoIP 分片已随仓库提供。自主部署时需配置自己的域名及 OAuth 设置。

[配置示例](wrangler.example.toml) · [数据面部署说明](https://github.com/AndrewWangDev/Panic_Design_Gateway/blob/main/README_zh.md#自主部署) · [工程设计说明](docs/engineering.zh-CN.md)

## 工程验证

| 仓库 | 已验证回归测试 | 证据 |
| :--- | :---: | :--- |
| 控制面 | **156 / 156** | [`2b019e3` 的 CI](https://github.com/AndrewWangDev/Panic_Design/actions/runs/47317543766) |
| 数据面 | **50 / 50** | [`a95a0e79` 的 CI](https://github.com/AndrewWangDev/Panic_Design_Gateway/actions/runs/47049589111) |

**2026-12-04** 已验证代码基线：控制面 Lint、14 个测试文件（其中 11 项 GeoIP 用例）、Next.js 构建，以及数据面类型检查均通过。审计覆盖范围、部署验收与已知边界见[工程验证](docs/engineering.zh-CN.md#6-工程验证与开发)。本地 OpenNext 预览已验证 RUN 和 AI What-if 的 W3 节点及两段 LGPA 路径。2026 年 12 月 GeoIP 数据发布后，生产控制台和两份分片通过了检查。

---

<div align="center">
  <p><strong>注入故障。观测结果。撤销实验。</strong></p>
  <p><a href="https://panic.andrewwangdev.com"><strong>开始体验 Panic Design →</strong></a> · <a href="https://github.com/AndrewWangDev/Panic_Design_Gateway">探索数据面</a></p>
</div>

[MIT 协议](LICENSE) · [隐私政策](https://panic.andrewwangdev.com/privacy) · [服务条款](https://panic.andrewwangdev.com/terms) · Built by [Andrew Wang Dev](https://andrewwangdev.com)。

IP Geolocation by [DB-IP](https://db-ip.com)，地理数据另按 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 授权。随附资产保留地址区间与经纬度，将相邻同坐标区间合并并切分为 gzip 前缀分片。见[数据来源与授权](public/geoip/LICENSE.txt)。
