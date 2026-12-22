import type { Language } from '@/lib/i18n';

export interface DocsAskAiContent {
  buttonLabel: string;
  helperText: string;
  copiedLabel: string;
  copiedAnnouncement: string;
  failedNotice: string;
  selectAllLabel: string;
  dismissLabel: string;
  textareaLabel: string;
  prompt: string;
}

const ZH_ASK_AI_PROMPT = `我刚复制了 Panic Design 的官方文档摘要，想了解它能做什么、是否适合我的场景，以及如何快速上手。

请按以下方式回复（严格以所附资料为准，不要编造未列出的接口、响应头、SDK 或底层 TCP 丢包能力）：
1. 如果我没有附加具体问题，请先用简洁易懂的语言概括：Panic Design 是什么、核心能测哪些故障，以及 3 种上手方式（Web 控制台 / REST API / 远程 MCP）。
2. 顺带提醒 2–3 条最容易踩坑的边界（例如：仅作用于 HTTP 代理层、无法直接代理 localhost/内网地址、控制面 API Key 与数据面 Chaos JWT 不能混用）。
3. 最后主动问我 1–2 个问题（例如我用的语言/HTTP 客户端、想测超时/重试/熔断还是畸形响应、希望手工测试还是接入 CI / AI Agent），再为我生成定制步骤或示例代码。

---

# Panic Design 官方技术摘要

## 1. 产品定位与工作原理
- **是什么**：Panic Design 是一个边缘原生的 HTTP 混沌工程平台（开源、可自托管），用于验证 HTTP 客户端、API 调用方和 AI Agent 的超时、重试、熔断、限流与异常响应处理能力。
- **零侵入集成**：无需在目标后端服务中安装 Agent 或修改业务代码；只需将待测 HTTP 请求发往边缘网关，实验仅影响经由网关转发的流量。
- **实验拓扑（W1 → W2 → W3）**：
  - \`W1 边缘入口\`：客户端请求进入 Panic Design 边缘网关。
  - \`W2 代理阶段\`：网关校验签名令牌、执行策略匹配与故障注入，LGPA 用于建模该中转跳路径。
  - \`W3 目标主机\`：仅对经授权的公网上游转发请求。
- **核心地址**：
  - 控制面（Web 控制台 / REST / MCP）：\`https://panic.andrewwangdev.com\`
  - 数据面（边缘网关）：\`https://gateway.andrewwangdev.com\`
  - API 文档：\`https://panic.andrewwangdev.com/docs\`

## 2. 双凭证鉴权（请勿混用）
- **控制面凭证（开发者 API 密钥，\`pd_live_...\`）**：用于签发/列出/撤销令牌、查询配额与审计日志、接入 MCP；通过 \`Authorization: Bearer $PANIC_DESIGN_API_KEY\` 传递。
- **数据面凭证（短期 Chaos JWT）**：用于向边缘网关发送实际测试流量；推荐通过 \`X-Chaos-Token: <jwt>\` 传递（也兼容 \`Authorization: Bearer <jwt>\`）。网关校验签名、有效期与撤销状态，并在转发到上游前清除实验凭据。

## 3. 支持的故障模式与策略参数
签发令牌（\`POST /api/v1/chaos/tokens\`）支持以下核心参数：
- \`targetHost\`（必填）：经授权的公网域名或公网 IP（可选带端口）。
- \`fault\`（必填）：
  - \`502\`：立即返回合成 502 Bad Gateway（\`bad_gateway\`）。
  - \`504\`：等待约 2 秒后返回合成 504 Gateway Timeout（\`gateway_timeout\`）。
  - \`429\`：返回合成 429 Too Many Requests（\`rate_limit_exceeded\`）。
  - \`444\`：确定性终止上游转发，返回空正文 HTTP 444 作为可观测故障信号。
  - \`latency\`：流量降级模式，可组合配置：
    - \`latency\`：基础延迟 \`0–10000\` ms（默认 \`0\`）。
    - \`jitter\`：抖动 \`0–10000\` ms（默认 \`0\`，不可大于 \`latency\`）。
    - \`distribution\`：延迟分布 \`Uniform\`（默认）| \`Normal\` | \`Spikes\`。
    - \`packetLoss\`：单个符合条件请求的模拟丢包概率 \`0–100%\`（默认 \`0\`）。命中时停止转发并返回空正文 HTTP 444（\`X-Chaos-Executed-Fault: DROP_444\`）；这是 HTTP 链路上的可观测丢包模拟，不是底层 TCP 丢包。
    - \`mutilationStrategy\`：上游响应变异 \`None\`（默认）| \`Unexpected EOF\` | \`Type Poisoning\` | \`Empty Shell\`。
- \`scope\`（可选）：流量匹配范围 \`Global\`（默认）| \`Cloud ASNs\` | \`Cellular\` | \`Cross-Region\` | \`Bots Only\`；未命中范围的已鉴权请求会直接透传上游（\`PASSTHROUGH\`）。
- \`customTtl\`（可选）：Agent API 令牌有效期 \`0.05–2\` 小时（默认 \`0.25\` 小时 = 15 分钟）。

## 4. 三种上手方式
1. **Web 控制台（最快体验）**：打开 \`https://panic.andrewwangdev.com\` 用 GitHub 登录 → 选择目标主机与故障策略（或用 AI AutoFill 由自然语言生成参数）→ 签发令牌 → 在 RUN 视图/命令行验证并在 \`/logs\` 查看审计 → 结束后撤销令牌。
2. **REST API（适合脚本与 CI）**：
   - \`POST /api/v1/chaos/tokens\`（签发） · \`GET /api/v1/chaos/tokens\`（列表） · \`DELETE /api/v1/chaos/tokens/:id\`（撤销单个）
   - \`POST /api/user/revoke-all\`（紧急撤销全部） · \`GET /api/user/stats\`（配额与槽位） · \`GET /api/audit/logs\`（查审计日志）
   - 最小测试流程：先用 \`$PANIC_DESIGN_API_KEY\` 签发拿到 \`jwtToken\`，再用 \`curl -i -H "X-Chaos-Token: $CHAOS_JWT" "https://gateway.andrewwangdev.com/你的路径"\` 发起测试，完成后撤销令牌。
3. **远程 MCP 与 Agent Skill（适合 Cursor / Claude Code / Codex / Antigravity）**：
   - MCP 端点：\`POST https://panic.andrewwangdev.com/api/mcp\`（无状态 Streamable HTTP，需携带 \`Authorization: Bearer $PANIC_DESIGN_API_KEY\` 与 \`Accept: application/json, text/event-stream\`，仅面向非浏览器 CLI/IDE 客户端）。
   - 提供 6 个工具：\`panic_get_quota_status\`、\`panic_list_chaos_tokens\`、\`panic_mint_chaos_token\`、\`panic_revoke_chaos_token\`、\`panic_revoke_all_chaos_tokens\`、\`panic_query_audit_logs\`；2 个资源（\`panic://specs/fault-matrix\`、\`panic://tokens/active\`）；1 个实验 Prompt（\`chaos_resilience_experiment\`）。
   - Agent Skill 文档：\`https://panic.andrewwangdev.com/SKILL.md\`。注意：MCP 负责策略与审计管理，实际测试 HTTP 请求仍需发往 \`https://gateway.andrewwangdev.com\`。

## 5. 可观测性与结果确认
- 网关自有诊断响应头（上游同名头会被网关剥离）：\`X-Chaos-Executed-Fault\`（权威实际执行结果，如 \`502\`、\`504\`、\`429\`、\`444\`、\`DROP_444\`、\`MUTATION:Type Poisoning\`、\`latency\`、\`NO_FAULT_TRIGGERED\`、\`UPSTREAM_ERROR\`、\`PASSTHROUGH\`、\`PASSTHROUGH_UPSTREAM_ERROR\`）、\`x-panic-colo\`、\`x-panic-t2\`（实际注入延迟 ms）、\`x-panic-t3\`（上游耗时 ms）、\`X-Chaos-Mutilated\`、\`X-Chaos-Mutation-Skipped\` 以及 \`cf-ray\`。
- 审计日志（\`GET /api/audit/logs\` 支持 \`page\`、\`limit\`、\`source\`、\`fault\`、\`target\`，其中 \`fault=latency\` 与 \`fault=PASSTHROUGH\` 为分组筛选）为异步写入且按令牌限流；网关执行日志会继承令牌签发来源（\`WEB_DASHBOARD\` 或 \`AGENT_API\`）。确认单次实验应结合 \`X-Chaos-Executed-Fault\`、\`tokenId\`、\`rayId\` 与时间戳，仅凭超时或无响应不能定性。

## 6. 配额、安全约束与不适用场景
- **配额**：每账号最多 **5** 个并发活跃令牌；另设每小时 **30** 次、每日 **100** 次的**共享账号调用配额**（UTC 窗口），共同覆盖 Web/REST/MCP 令牌签发、Dashboard RUN 探测、AI What-if 与 AI AutoFill（执行前置校验或槽位失败时自动退还；已派发的 Workers AI 推理超时不退还）。
- **SSRF 防护（Fail-Closed）**：仅允许公网域名或公网 IP；双栈 A + AAAA 校验会阻断回环地址（\`127.0.0.1\`、\`::1\`）、链路本地地址（\`169.254.169.254\`）及私有内网网段，因此不能直接指向 \`localhost\` 或内网服务。
- **合规与边界**：仅用于测试你自有或已获明确授权的系统；不提供宿主机 CPU/内存压测、DNS 投毒或真实 TCP/IP 内核层丢包。`;

const EN_ASK_AI_PROMPT = `I just copied this reference summary from the Panic Design documentation so I can understand what it does, whether it fits my use case, and how to get started.

Please respond with these guidelines (stay strictly grounded in the facts below—do not invent undocumented endpoints, headers, SDKs, or kernel-level TCP packet dropping):
1. If I haven't asked a specific question yet, start with a concise, plain-English overview: what Panic Design is, what failures it can test, and the 3 ways to start (Web Console, REST API, or Remote MCP).
2. Call out 2–3 practical boundaries upfront (HTTP proxy layer only, no private/localhost upstream targets, and keeping the Control Plane API Key separate from the Data Plane Chaos JWT).
3. Then ask me 1–2 short follow-up questions (e.g., my language/HTTP client, which failure mode I want to verify, and whether I want manual testing, CI automation, or AI agent integration) so you can give me tailored steps or runnable code next.

---

# Panic Design Official Technical Summary

## 1. What It Is & How It Works
- **Overview**: Panic Design is an open-source, self-hostable, edge-native HTTP chaos engineering platform for testing client timeouts, retries, circuit breakers, rate-limit handling, and malformed/truncated responses.
- **Zero-code target integration**: No fault-injection agent or SDK is required inside the target backend. Route selected HTTP test traffic through the edge gateway; only requests sent through the gateway are affected.
- **Experiment topology (\`W1 → W2 → W3\`)**:
  - \`W1 Edge ingress\`: Client requests enter the Panic Design Gateway.
  - \`W2 Proxy stage\`: The gateway verifies the signed token, evaluates scope, and applies fault injection (LGPA models this hop's path).
  - \`W3 Target host\`: Forwarded requests reach your authorized public upstream service.
- **Core URLs**:
  - Control Plane (Web Console / REST / MCP): \`https://panic.andrewwangdev.com\`
  - Data Plane (Edge Gateway): \`https://gateway.andrewwangdev.com\`
  - API Documentation: \`https://panic.andrewwangdev.com/docs\`

## 2. Two-Credential Auth Model (Keep Separate)
- **Control Plane — Developer API Key (\`pd_live_...\`)**: Persistent credential for minting/listing/revoking tokens, checking quotas, querying audit logs, and connecting MCP via \`Authorization: Bearer $PANIC_DESIGN_API_KEY\`.
- **Data Plane — Short-Lived Chaos JWT**: Ephemeral experiment token sent to the edge gateway via \`X-Chaos-Token: <jwt>\` (recommended; \`Authorization: Bearer <jwt>\` is also accepted). The gateway verifies signature, expiry, and revocation state, and strips experiment credentials before forwarding upstream.

## 3. Fault Modes & Policy Parameters
Minting a token (\`POST /api/v1/chaos/tokens\`) accepts:
- \`targetHost\` (required): Authorized public hostname or public IP (with optional port).
- \`fault\` (required):
  - \`502\`: Immediate synthetic 502 Bad Gateway (\`bad_gateway\`).
  - \`504\`: ~2-second stall followed by synthetic 504 Gateway Timeout (\`gateway_timeout\`).
  - \`429\`: Synthetic 429 Too Many Requests (\`rate_limit_exceeded\`).
  - \`444\`: Deterministically stops upstream forwarding and returns an empty HTTP 444 as an observable fault signal.
  - \`latency\`: Traffic degradation mode with optional modifiers:
    - \`latency\`: Base delay \`0–10000\` ms (default \`0\`).
    - \`jitter\`: Variance \`0–10000\` ms (default \`0\`; must be \`<= latency\`).
    - \`distribution\`: \`Uniform\` (default) | \`Normal\` | \`Spikes\`.
    - \`packetLoss\`: Independent per-request probability (\`0–100%\`, default \`0\`) of simulated HTTP-path loss. A hit stops upstream forwarding and returns an empty HTTP 444 (\`X-Chaos-Executed-Fault: DROP_444\`). This emulates observable loss at the HTTP layer, not raw TCP packet drops.
    - \`mutilationStrategy\`: Upstream response mutation — \`None\` (default) | \`Unexpected EOF\` | \`Type Poisoning\` | \`Empty Shell\`.
- \`scope\` (optional): \`Global\` (default) | \`Cloud ASNs\` | \`Cellular\` | \`Cross-Region\` | \`Bots Only\`. Authorized requests outside scope pass through without fault injection (\`PASSTHROUGH\`).
- \`customTtl\` (optional): Agent API token lifetime in hours (\`0.05–2\`, default \`0.25\` = 15 minutes).

## 4. Three Ways to Get Started
1. **Web Console (Fastest interactive start)**: Sign in with GitHub at \`https://panic.andrewwangdev.com\` → configure a policy (or use AI AutoFill from natural language) → mint a token → test via RUN or CLI and inspect \`/logs\` → revoke when done.
2. **REST API (Scripts & CI)**:
   - \`POST /api/v1/chaos/tokens\` (mint) · \`GET /api/v1/chaos/tokens\` (list) · \`DELETE /api/v1/chaos/tokens/:id\` (revoke one)
   - \`POST /api/user/revoke-all\` (revoke all) · \`GET /api/user/stats\` (quota & active slots) · \`GET /api/audit/logs\` (audit query)
   - Minimal workflow: mint a token with \`$PANIC_DESIGN_API_KEY\` to obtain \`jwtToken\`, send \`curl -i -H "X-Chaos-Token: $CHAOS_JWT" "https://gateway.andrewwangdev.com/<path>"\`, then revoke the token.
3. **Native Remote MCP & Agent Skill (Cursor, Claude Code, Codex, Antigravity)**:
   - MCP endpoint: \`POST https://panic.andrewwangdev.com/api/mcp\` (Stateless Streamable HTTP with \`Authorization: Bearer $PANIC_DESIGN_API_KEY\` and \`Accept: application/json, text/event-stream\`; non-browser CLI/IDE clients only).
   - 6 tools: \`panic_get_quota_status\`, \`panic_list_chaos_tokens\`, \`panic_mint_chaos_token\`, \`panic_revoke_chaos_token\`, \`panic_revoke_all_chaos_tokens\`, \`panic_query_audit_logs\`; 2 resources (\`panic://specs/fault-matrix\`, \`panic://tokens/active\`); 1 prompt (\`chaos_resilience_experiment\`).
   - Agent Skill guide: \`https://panic.andrewwangdev.com/SKILL.md\`. Note: MCP manages policies and audit queries; actual HTTP test traffic is still sent directly to \`https://gateway.andrewwangdev.com\`.

## 5. Observability & Verification
- Gateway-owned diagnostic headers (upstream headers with these names are stripped): \`X-Chaos-Executed-Fault\` (authoritative outcome: \`502\`, \`504\`, \`429\`, \`444\`, \`DROP_444\`, \`MUTATION:Type Poisoning\`, \`latency\`, \`NO_FAULT_TRIGGERED\`, \`UPSTREAM_ERROR\`, \`PASSTHROUGH\`, \`PASSTHROUGH_UPSTREAM_ERROR\`), \`x-panic-colo\`, \`x-panic-t2\` (injected delay ms), \`x-panic-t3\` (upstream RTT ms), \`X-Chaos-Mutilated\`, \`X-Chaos-Mutation-Skipped\`, and \`cf-ray\`.
- Audit logs (\`GET /api/audit/logs\`, filterable by \`page\`, \`limit\`, \`source\`, \`fault\`, and \`target\`, where \`fault=latency\` and \`fault=PASSTHROUGH\` act as grouped filters) are written asynchronously and rate-limited per token. Gateway records inherit the minted token's \`source\` (\`WEB_DASHBOARD\` or \`AGENT_API\`). Confirm execution using \`X-Chaos-Executed-Fault\` plus \`tokenId\`, \`rayId\`, and timestamp—never rely on a timeout or missing response alone.

## 6. Quotas, Security Guardrails & Out-of-Scope Cases
- **Quotas**: Up to **5** concurrent active tokens per account, plus a **shared account invocation quota** of **30/hour** and **100/day** (UTC windows) covering Web/REST/MCP token minting, Dashboard RUN probes, AI What-if, and AI AutoFill (failed pre-execution/slot checks refund automatically; dispatched Workers AI inference timeouts are not refunded).
- **SSRF protection (Fail-Closed)**: Public hostnames or public IP[:port] only. Dual-stack A + AAAA checks block loopback (\`127.0.0.1\`, \`::1\`), link-local (\`169.254.169.254\`), and private/internal subnets—\`localhost\` and private LAN hosts cannot be targeted directly.
- **Boundaries**: Intended only for systems you own or are explicitly authorized to test; does not perform host CPU/memory chaos, DNS poisoning, or raw TCP/IP packet drops.`;

export const DOCS_ASK_AI_CONTENT: Record<Language, DocsAskAiContent> = {
  'zh-CN': {
    buttonLabel: '复制内容，去问 AI',
    helperText: '粘贴到你常用的 AI，了解 Panic Design 能做什么、怎么用。',
    copiedLabel: '已复制',
    copiedAnnouncement: '已复制中文提示词内容',
    failedNotice: '自动复制失败，请手动选中下方内容并复制。',
    selectAllLabel: '全选',
    dismissLabel: '关闭',
    textareaLabel: '可手动复制的 AI 提示词内容',
    prompt: ZH_ASK_AI_PROMPT,
  },
  en: {
    buttonLabel: 'Copy text to ask AI',
    helperText: 'Paste it into your AI assistant to learn what Panic Design does and how to get started.',
    copiedLabel: 'Copied',
    copiedAnnouncement: 'Copied English prompt text',
    failedNotice: 'Automatic copy failed. Select and copy the text below manually.',
    selectAllLabel: 'Select all',
    dismissLabel: 'Dismiss',
    textareaLabel: 'Manual copy prompt text for AI assistant',
    prompt: EN_ASK_AI_PROMPT,
  },
};
