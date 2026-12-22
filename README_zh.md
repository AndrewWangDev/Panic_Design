<div align="center">
  <a href="https://panic.andrewwangdev.com"><img src="docs/readme/hero.svg" alt="Panic Design — 注入故障，观测结果，撤销实验" width="100%" /></a>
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

网关在 HTTP 请求链路上通过延迟、抖动和可观测丢包信号模拟 L4 风格的网络退化，并在代理层注入 L7 故障及响应内容变异。实验仅覆盖经由网关的流量。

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
> **为什么使用 HTTP 444？** 如果网关直接静默丢弃请求，客户端将难以区分网关主动注入的故障、请求尚未抵达网关，或回程链路失败。在 latency 模式下，`packetLoss` 指定每个符合条件的 HTTP 请求的模拟丢包概率。命中时，网关停止向源站转发、返回空正文 HTTP 444 及 `X-Chaos-Executed-Fault: DROP_444`，并在审计日志中记录 `injectedFault="DROP_444"`。直接配置 `fault="444"` 则是独立的确定性故障策略（`X-Chaos-Executed-Fault: 444` / `injectedFault="444"`）。单纯超时并不能证明故障注入成功，须结合 `X-Chaos-Executed-Fault` 响应头与对应审计事件验证。这是 HTTP 链路上的丢包模拟，不是实际 TCP 数据包丢弃。

## 快速体验

### 1. 配置实验

打开[在线控制台](https://panic.andrewwangdev.com)，使用 GitHub 登录。选择经过授权的 HTTPS 源站，设置 Global 范围及 `502` 故障，签发短时令牌。也可使用 **AI AutoFill** 根据自然语言生成实验参数，审核后再签发令牌。

### 2. 注入并观测

在 Shell 中安全设置 `PANIC_TOKEN` 为签发的 Chaos JWT，然后向授权源站存在的只读路径发送请求：

```bash
curl -i -H "X-Chaos-Token: $PANIC_TOKEN" \
  "https://gateway.andrewwangdev.com/health"
```

当请求有效且命中 502 策略时，预期返回合成 HTTP `502` 与 `X-Chaos-Executed-Fault: 502`。以直连源站的健康响应为基线，检查 `X-Chaos-Executed-Fault`、`x-panic-*` 响应头、审计记录及 RUN 可视化。对比实际实验结果，并使用 AI What-if 探索假设场景。

### 3. 撤销实验

撤销实验令牌，并验证后续网关请求被拒绝。确认直接访问源站的基线仍然正常。请妥善保管 JWT 和开发者凭证。详见[撤销机制](docs/engineering.zh-CN.md#令牌撤销)。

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

使用令牌 ID、Ray ID 和执行时间，将实验响应与结构化审计事件关联。

## 系统架构

![Panic Design 控制面与独立数据面](docs/readme/architecture.svg)

| 平面 | 职责 | 技术栈 |
| :--- | :--- | :--- |
| **控制面**（本仓库） | 身份认证、AI 配置、策略校验、令牌生命周期、配额、审计 UI、REST、MCP | Next.js 16 · OpenNext · Auth.js · Prisma · D1 · Workers AI |
| **[数据面](https://github.com/AndrewWangDev/Panic_Design_Gateway)** | 令牌校验、目的地址安全检查、范围匹配、故障注入、代理与异步审计写入 | Hono · Cloudflare Workers · D1 |

### 探索模拟网络路径

LGPA 结合入口 PoP 的地理位置、目标 IP 坐标和由 15 个节点组成的模拟拓扑，对考虑延迟的网络场景建模。

支持 IPv4 和 IPv6 离线定位，使用压缩前缀索引、按需二分查找及坐标缓存。

[阅读工程设计说明 →](docs/engineering.zh-CN.md) · [GeoIP 数据署名](public/geoip/LICENSE.txt)

## 为可控实验而设计

- 使用独立 HS256 签名密钥，启用令牌有效期检查与配额管理。开发者凭证与实验令牌分离。
- 转发至上游前验证目标地址并执行 DNS 安全检查。详见[安全模型](docs/engineering.zh-CN.md#5-安全与剩余风险)。
- 分布式令牌撤销，采用有界缓存和故障时拒绝请求的保护机制。详见[撤销机制](docs/engineering.zh-CN.md#令牌撤销)。
- 异步记录审计事件，日志清理计划可配置。详见[保留策略](docs/engineering.zh-CN.md#审计日志保留)。

专为可控的 HTTP 层韧性实验设计。仅测试自有或获得明确授权的系统。

## 自主部署

需要 Node.js 22.19+、Cloudflare Workers、D1、Workers AI、GitHub OAuth 和 Turnstile。控制面、数据面独立部署，共享 D1 数据库及专用 `CHAOS_JWT_SECRET`。

```bash
git clone https://github.com/AndrewWangDev/Panic_Design.git
cd Panic_Design
npm ci
npx prisma generate
cp wrangler.example.toml wrangler.toml
cp .env.example .env         # Next.js 本地开发（`npm run dev`）
cp .env.example .dev.vars    # OpenNext / Wrangler 本地预览
```

在 `wrangler.toml` 与 `.env` / `.dev.vars` 中配置资源、Binding 和密钥。如需在本地同时运行两个独立 Worker 并**共享同一份本地 D1 数据**，请在两个仓库的 `wrangler.toml` 中配置完全一致的 `database_name` 与 `database_id`，在迁移和双进程启动时传入同一个 `--persist-to` 持久化目录（例如 `../.panic-d1-state`），并在控制面 `.dev.vars` 中设置 `DATA_PLANE_URL="http://127.0.0.1:8788"`：

```bash
# 1. 在共享本地 D1 目录中应用全部迁移（0001–0005）
npx wrangler d1 migrations apply DB --local --persist-to ../.panic-d1-state

# 2. 构建并启动控制面本地 Workerd 预览（8787 端口）
npx opennextjs-cloudflare build
npx opennextjs-cloudflare preview -- --persist-to ../.panic-d1-state --port 8787
```

随后在独立的[数据面仓库](https://github.com/AndrewWangDev/Panic_Design_Gateway/blob/main/README_zh.md#自主部署)使用相同的持久化目录（`npx wrangler dev --persist-to ../.panic-d1-state --port 8788`）和一致的 `CHAOS_JWT_SECRET` 启动网关。

三种运行模式区别：
- **Next.js 本地开发（`npm run dev`）**：读取 `.env` / `.env.local`，适合快速调试前端界面，不运行于 Cloudflare Workerd 运行时。
- **OpenNext / Workerd 本地预览（`npx opennextjs-cloudflare preview`）**：读取 `.dev.vars` 与 `wrangler.toml`，在本地真实加载 D1、`ASSETS` 与 Workers AI 绑定。
- **生产部署（`npm run deploy`）**：通过 `--remote` 应用远程 D1 迁移、使用 `wrangler secret put` 注入密钥并部署至 Cloudflare Workers。

支持从空库按 `0001`–`0005` 全量初始化（不支持从仅含 `0001` 且已有用户数据的早期数据库原地升级）。未配置 `DATA_PLANE_URL` 时默认指向 `https://gateway.andrewwangdev.com`；若显式配置了非法地址，控制面将 Fail-Closed 报错而不会静默将实验令牌发往官方网关。可通过可选 `GATEWAY_SELF_HOSTS` 补充自托管网关别名防自环限制。生成好的 GeoIP 分片已随仓库提供；自主部署时需配置自己的域名及 OAuth 回调地址。

[配置示例](wrangler.example.toml) · [数据面部署说明](https://github.com/AndrewWangDev/Panic_Design_Gateway/blob/main/README_zh.md#自主部署) · [OpenNext 部署与开发](docs/engineering.zh-CN.md#opennext-部署与开发)

## 工程验证

在本地干净检出环境中复现验证：

```bash
npx prisma generate
npm run lint
npx tsc --noEmit
npm test
python -m unittest tests/test_geoip_scripts.py
```

| 仓库 | 最近一次已发布 `main` CI | 实时工作流 |
| :--- | :--- | :--- |
| 控制面 | **246 / 246** Vitest + Lint + 构建（[`db867c8`](https://github.com/AndrewWangDev/Panic_Design/actions/runs/51000181205)） | [CI 工作流](https://github.com/AndrewWangDev/Panic_Design/actions/workflows/ci.yml) |
| 数据面 | **56 / 56** Vitest + 类型检查（[`ed63284`](https://github.com/AndrewWangDev/Panic_Design_Gateway/actions/runs/50005877125)） | [CI 工作流](https://github.com/AndrewWangDev/Panic_Design_Gateway/actions/workflows/ci.yml) |

请参阅[工程文档](docs/engineering.zh-CN.md#6-工程验证与开发)，了解实现细节及验证结果。

AI What-if 返回简短的场景分析，在未明确迁移节点时沿用 RUN 地图坐标。What-if 与 AutoFill 均通过 `Server-Timing` 提供各阶段耗时。两条接口从收到请求到返回校验结果的实测数据详见 [Workers AI 中英文耗时对照](docs/aiops-latency.md)。

---

<div align="center">
  <p><strong>注入故障。观测结果。撤销实验。</strong></p>
  <p><a href="https://panic.andrewwangdev.com"><strong>开始体验 Panic Design →</strong></a> · <a href="https://github.com/AndrewWangDev/Panic_Design_Gateway">探索数据面</a></p>
</div>

[MIT 协议](LICENSE) · [隐私政策](https://panic.andrewwangdev.com/privacy) · [服务条款](https://panic.andrewwangdev.com/terms) · Built by [Andrew Wang Dev](https://andrewwangdev.com)。

IP Geolocation by [DB-IP](https://db-ip.com)，地理数据另按 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 授权。随附数据由 DB-IP 原始数据转换而来。见[数据来源与授权](public/geoip/LICENSE.txt)和 [World Atlas 底图声明](public/world-110m.LICENSE.txt)。
