import type { Language } from './index';

export type ChangeType = 'Feature' | 'Bugfix' | 'Security' | 'Tooling';

export interface ChangelogEntry {
  type: ChangeType;
  text: string;
}

export interface ChangelogRelease {
  version: string;
  date: string;
  changes: readonly ChangelogEntry[];
}

export interface ChangelogLocaleData {
  title: string;
  subtitle: string;
  typeLabels: Readonly<Record<ChangeType, string>>;
  releases: readonly ChangelogRelease[];
}

export const CHANGELOG_CONTENT: Readonly<Record<Language, ChangelogLocaleData>> = {
  en: {
    title: 'About Panic Design',
    subtitle: 'Changes to experiment execution, observability, and the Dashboard.',
    typeLabels: {
      Feature: 'Feature',
      Bugfix: 'Bugfix',
      Security: 'Security',
      Tooling: 'Tooling',
    },
    releases: [
      {
        version: 'v2.3.3 - What-if Reliability and Chinese Preset Fix',
        date: 'December 21, 2026',
        changes: [
          {
            type: 'Bugfix',
            text: 'What-if uses the latest eligible RUN snapshot. Form edits preserve that baseline, and late responses are discarded after a new RUN or cancellation. If the response body could not be read, the Dashboard flags the incomplete RUN and retains available telemetry.',
          },
          {
            type: 'Bugfix',
            text: 'What-if validates forecasts before updating the map, preserves RUN coordinates for unchanged nodes, and distinguishes missing timings, blocked routes, and packet-loss probabilities. Geography and parameter conflicts appear alongside the forecast.',
          },
          {
            type: 'Bugfix',
            text: 'The Simplified Chinese Edge Node Outage preset now returns a validated HTTP 502 forecast directly. It explains in Chinese that the early gateway response skips the Empty Shell mutation.',
          },
          {
            type: 'Bugfix',
            text: 'AI-assisted editing shows a spinner and progress text while generating a proposal. The text stays visible when reduced motion is enabled.',
          },
          {
            type: 'Feature',
            text: 'AI-assisted editing has updated English and Simplified Chinese labels, example instructions that fill the request field, and a clearer change preview. Regenerate change proposal submits the current request again. Apply changes updates the form with the previewed values.',
          },
          {
            type: 'Bugfix',
            text: 'An explicit request for 200 ms of base latency and 5% packet loss now produces a validated latency-mode preview, including when the current form is set to HTTP 502. Compatible settings are preserved.',
          },
        ],
      },
      {
        version: 'v2.3.2 - Next.js 16.5.3 Security Update, Audit Log Polling & Console Reliability',
        date: 'December 17, 2026',
        changes: [
          {
            type: 'Security',
            text: 'Upgraded the control plane to Next.js 16.5.3 (incorporating the v16.5.2 security fixes) together with eslint-config-next 16.5.3, @opennextjs/cloudflare 1.21.1, and Cloudflare Wrangler 4.175.0 across both repositories, and resolved the dev-tree semver advisory (GHSA-rfgr-cjwv-66j6) for zero npm audit vulnerabilities.',
          },
          {
            type: 'Bugfix',
            text: 'Fixed Audit Logs (/logs) 6-second auto-refresh and visibility wakeups aborting slow in-flight or manual requests by switching to post-settlement serial polling, stabilized filter bar layout and opaque dropdown styling, and preserved Gateway status and execution telemetry in Web RUN when response body reads fail.',
          },
          {
            type: 'Bugfix',
            text: 'Improved AgentSkillModal viewport scrolling and clipboard copy feedback so success is shown only after clipboard writes resolve and stale feedback clears immediately on rapid re-clicks.',
          },
          {
            type: 'Tooling',
            text: 'Added monthly automated offline DB-IP GeoIP shard updates with bounded decompression checksum verification (SHA-1 and MD5), aligned minimum Node.js engine declarations to >=22.19.0, clarified exact vs. grouped audit fault filter docs, and updated same-major dependencies (React 19.3.1, lucide-react 1.94.0, esbuild 0.28.2, Vite 8.4.4, and @cloudflare/workers-types 5.20261216.1).',
          },
        ],
      },
      {
        version: 'v2.3.1 - General Availability Polish, Full Bilingual Coverage & Deterministic Tests',
        date: 'December 15, 2026',
        changes: [
          {
            type: 'Feature',
            text: 'Completed English and Simplified Chinese (EN / 简体中文) localization for API Documentation (/docs), Changelog (/changelog), Privacy Policy (/privacy), and Terms of Service (/terms), preserving server-side metadata and technical/compliance semantics.',
          },
          {
            type: 'Feature',
            text: 'Added cross-tab language synchronization in LanguageProvider via window storage events with SSR safety, listener cleanup, invalid-value filtering, and browser-locale fallback on storage clear.',
          },
          {
            type: 'Bugfix',
            text: 'Removed remaining Beta labels across the homepage and capacity notices, unified user-facing Panic Design branding, and replaced the empty footer copyright anchor with static text.',
          },
          {
            type: 'Tooling',
            text: 'Added deterministic default DoH and test-upstream fetch mocks to the Gateway test suite to eliminate external network flakiness in CI while preserving specialized DNS and upstream failure tests.',
          },
        ],
      },
      {
        version: 'v2.3.0 - Bilingual Console (EN / 简体中文) & UI Polish',
        date: 'December 15, 2026',
        changes: [
          {
            type: 'Feature',
            text: 'Added English and Simplified Chinese (EN / 简体中文) language switching in the navigation bar with automatic browser locale detection and localStorage persistence across core console workflows (Home, Dashboard, Audit Logs, Account Menu, World Map, Post-Mortem, Rolling Audit Feed, and Agent Skills modal).',
          },
          {
            type: 'Feature',
            text: 'Replaced the ASCII diagram on the API Documentation page with a responsive, accessible W1 → W2 → W3 experiment topology view.',
          },
          {
            type: 'Bugfix',
            text: 'Aligned the Dashboard Rolling Audit Feed with 6-tier execution outcome telemetry (DROP_444, MUTATION:*, NO_FAULT_TRIGGERED, UPSTREAM_ERROR, PASSTHROUGH_UPSTREAM_ERROR) without attributing unexecuted drop/mutation policies to pure latency events, and completed missing Chinese translations for minted JWT badges, 444 modal notices, Post-Mortem drop counters, and Turnstile client errors.',
          },
          {
            type: 'Bugfix',
            text: 'Refined the homepage metrics strip with symmetrical grid spacing, concise labels, and theme-aware info tooltips, improved navbar branding consistency and mobile layout spacing, and fixed long hostname wrapping in the Audit Logs Top Target Host KPI card.',
          },
          {
            type: 'Tooling',
            text: 'Updated same-major dependencies across both repositories, including Next.js 16.5.1, @opennextjs/cloudflare 1.21.0, @modelcontextprotocol/server 2.5.0, Hono 4.13.27, jose 6.3.1, Vite 8.4.3, and Vitest 5.1.2.',
          },
        ],
      },
      {
        version: 'v2.2.1 - Dependency Security Update',
        date: 'December 14, 2026',
        changes: [
          {
            type: 'Security',
            text: 'Updated the control plane and Gateway to Vite 8.3.8 and Rolldown 1.2.19 to address CVE-2026-140097 in the Vite development server.',
          },
          {
            type: 'Tooling',
            text: 'Updated the Cloudflare Wrangler CLI to 4.173.1 in both repositories.',
          },
        ],
      },
      {
        version: 'v2.2.0 - Execution Outcome Telemetry, Remote MCP & Security Hardening',
        date: 'December 8, 2026',
        changes: [
          {
            type: 'Feature',
            text: 'Launched the native Remote Streamable HTTP MCP endpoint (/api/mcp) exposing chaos token management, audit log queries, fault-matrix resources, and guided resilience experiment prompts.',
          },
          {
            type: 'Feature',
            text: 'Migrated target-IP geolocation to bundled offline DB-IP City Lite shards served via Cloudflare Workers Assets for deterministic W3 coordinate resolution.',
          },
          {
            type: 'Feature',
            text: 'Introduced the authoritative X-Chaos-Executed-Fault Gateway header and deterministic 6-tier execution outcome classification (DROP_444, MUTATION:*, latency, NO_FAULT_TRIGGERED, UPSTREAM_ERROR, PASSTHROUGH, PASSTHROUGH_UPSTREAM_ERROR).',
          },
          {
            type: 'Feature',
            text: 'Updated Audit Logs summaries and Dashboard Web RUN Post-Mortem metrics to report actual executed faults separately from total audit events and configured token policies.',
          },
          {
            type: 'Feature',
            text: 'Replaced the Dashboard token mock view with a schema-accurate Token Payload Preview / Decoded JWT inspector, aligned latency distribution previews (Uniform, Normal, Spikes) with Gateway math, and clarified homepage metric disclosures.',
          },
          {
            type: 'Security',
            text: 'Unified Cloudflare Turnstile verification across all GitHub sign-in entry points, moved Dashboard probe JWT transport to the X-Chaos-Token header, and enabled 180-day scheduled audit log retention cleanup.',
          },
          {
            type: 'Security',
            text: 'Stripped upstream-supplied x-panic-* and X-Chaos-* diagnostic headers before emitting Gateway telemetry, enforced geographic and non-negative latency bounds on AIOps outputs, and isolated upstream fetch failures from Gateway-internal 500 errors.',
          },
          {
            type: 'Bugfix',
            text: 'Hardened Type Poisoning across root primitives, arrays, and special JSON property names (such as __proto__), skipped Unexpected EOF on empty bodies, and fixed uppercase bracketed IPv6 host parsing.',
          },
          {
            type: 'Bugfix',
            text: 'Fixed Turnstile challenge error/timeout/delayed-reset isolation, normalized TOKEN_MINTED audit latency semantics, and guaranteed one-time minted JWT delivery even when the draft form changes mid-flight.',
          },
        ],
      },
      {
        version: 'v2.1.0 - Agent Skills, Gateway Safeguards & Audit Updates',
        date: 'November 19, 2026',
        changes: [
          {
            type: 'Feature',
            text: 'Published Agent Skill installation examples and made the guide available at /SKILL.md.',
          },
          {
            type: 'Feature',
            text: 'Added audit and Dashboard views for empty HTTP 444 responses, policy passthrough, latency, jitter, simulated loss, and response mutation.',
          },
          {
            type: 'Security',
            text: 'Added account-state checks to protected routes and quota handling after account deletion.',
          },
          {
            type: 'Security',
            text: 'Added a second active-token check during Agent API issuance.',
          },
          {
            type: 'Security',
            text: 'Added isolate-local revocation caching, case-insensitive bearer parsing, and Gateway CORS preflight handling.',
          },
          {
            type: 'Security',
            text: 'Added credential redaction for audit URLs and example Wrangler configuration.',
          },
          {
            type: 'Bugfix',
            text: 'Eliminated Windows Chromium native spin button steppers and subpixel scrollbar artifacts across AIOps What-If simulation and parameter inputs via global CSS reset and bespoke dark scrollbar styling.',
          },
          {
            type: 'Bugfix',
            text: 'Added quota refunds when a Gateway probe fails.',
          },
        ],
      },
      {
        version: 'v2.0.0 - Agent API, Response Mutation & Gateway Security',
        date: 'November 2026',
        changes: [
          {
            type: 'Feature',
            text: 'Added the Agent API for minting experiment tokens with a Developer API Key. The service stores a SHA-256 hash of the key.',
          },
          {
            type: 'Feature',
            text: 'Added the D1-backed Audit Logs console for recorded Gateway events, Ray IDs, ingress PoP codes, and fault details.',
          },
          {
            type: 'Feature',
            text: 'Added response mutation modes for supported responses: Unexpected EOF text truncation, Type Poisoning for JSON, and Empty Shell JSON replacement.',
          },
          {
            type: 'Feature',
            text: 'Added a deterministic empty HTTP 444 response as an observable simulated loss signal.',
          },
          {
            type: 'Feature',
            text: 'Supported dual-header edge ingress (X-Chaos-Token & Authorization: Bearer) with automated header scrubbing to prevent upstream credential leakage.',
          },
          {
            type: 'Security',
            text: 'Separated web session authentication from Gateway token signing with a dedicated CHAOS_JWT_SECRET.',
          },
          {
            type: 'Security',
            text: 'Added A and AAAA destination checks for private and other restricted addresses before forwarding.',
          },
          {
            type: 'Security',
            text: 'Cleared Developer API Key credentials when an account is deleted.',
          },
          {
            type: 'Bugfix',
            text: 'Resolved quota refund race conditions by migrating to atomic database decrement operators.',
          },
          {
            type: 'Bugfix',
            text: 'Requested identity encoding for eligible response-mutation experiments and handled compressed upstream bodies.',
          },
        ],
      },
      {
        version: 'v1.4.0 - Privacy, Terms & Dashboard Updates',
        date: 'June 6, 2026',
        changes: [
          {
            type: 'Feature',
            text: 'Published the hosted service Privacy Policy and Terms of Service.',
          },
          {
            type: 'Feature',
            text: 'Added quota use and reset information to the account menu.',
          },
          {
            type: 'Feature',
            text: 'Added a shared dialog for network errors, rate limits, and credential warnings.',
          },
          {
            type: 'Bugfix',
            text: 'Fixed hydration mismatches in browser-dependent components.',
          },
          {
            type: 'Bugfix',
            text: 'Updated RUN state handling and cleared stale instructions before repeat runs.',
          },
        ],
      },
      {
        version: 'v1.3.0 - Abuse Prevention & Quota Management',
        date: 'June 4, 2026',
        changes: [
          {
            type: 'Feature',
            text: 'Added Cloudflare Turnstile to help limit automated abuse.',
          },
          {
            type: 'Feature',
            text: 'Added hourly and daily quota limits for experiment token issuance.',
          },
          {
            type: 'Feature',
            text: 'Established a strict concurrency cap for Active Tokens (Max 5 per account) and introduced granular Custom TTL validation for JWT expiration.',
          },
          {
            type: 'Bugfix',
            text: 'Updated Turnstile retry handling after intermittent loading failures.',
          },
          {
            type: 'Bugfix',
            text: 'Separated configuration generation from Gateway experiment quota handling.',
          },
        ],
      },
      {
        version: 'v1.2.0 - AI Configuration & Validation',
        date: 'June 2, 2026',
        changes: [
          {
            type: 'Feature',
            text: 'Added Cloudflare Workers AI to propose experiment settings from natural-language instructions.',
          },
          {
            type: 'Feature',
            text: 'Added checks for unsafe or unsupported AI requests.',
          },
          {
            type: 'Feature',
            text: 'Added AI-generated comparisons for hypothetical experiment outcomes.',
          },
          {
            type: 'Bugfix',
            text: 'Added response schema validation and checks for conflicting fault parameters.',
          },
          {
            type: 'Bugfix',
            text: 'Updated AI AutoFill state handling when requests are interrupted.',
          },
        ],
      },
      {
        version: 'v1.1.0 - Topology View & LGPA',
        date: 'May 31, 2026',
        changes: [
          {
            type: 'Feature',
            text: 'Added a TopoJSON map for viewing the modeled W1, W2, and W3 path.',
          },
          {
            type: 'Feature',
            text: 'Added Latency-Guided Proximity Arbitration (LGPA) to model a candidate W2 from available coordinates and timing.',
          },
          {
            type: 'Feature',
            text: 'Added terminal output and map animation driven by experiment settings.',
          },
          {
            type: 'Bugfix',
            text: 'Improved label placement in the topology view.',
          },
          {
            type: 'Bugfix',
            text: 'Updated telemetry parsing to display the reported ingress PoP location as W1.',
          },
        ],
      },
      {
        version: 'v1.0.0 - Control Plane & Gateway',
        date: 'May 29, 2026',
        changes: [
          {
            type: 'Feature',
            text: 'Added signed JWTs and built the experiment Dashboard with lucide-react and d3-geo.',
          },
          {
            type: 'Feature',
            text: 'Integrated Prisma for data access.',
          },
          {
            type: 'Feature',
            text: 'Separated control-plane policy management from Gateway request execution.',
          },
          {
            type: 'Feature',
            text: 'Added GitHub OAuth sign-in with NextAuth.js.',
          },
          {
            type: 'Feature',
            text: 'Added HTTP status fault injection and L4-style degradation emulation on the request path.',
          },
          {
            type: 'Feature',
            text: 'Moved the control plane to Cloudflare Workers using OpenNext.',
          },
        ],
      },
    ],
  },
  'zh-CN': {
    title: '关于 Panic Design',
    subtitle: '记录实验执行能力、可观测性与控制台的演进历程。',
    typeLabels: {
      Feature: '功能',
      Bugfix: '修复',
      Security: '安全',
      Tooling: '工具',
    },
    releases: [
      {
        version: 'v2.3.3 - What-if 可靠性与中文预设修复',
        date: '2026 年 12 月 21 日',
        changes: [
          {
            type: 'Bugfix',
            text: 'What-if 使用最近一次可用的 RUN 快照。修改表单会保留该基线，新 RUN 或取消后到达的旧结果会被丢弃。若响应正文无法读取，仪表盘会提示 RUN 不完整，并保留可用遥测。',
          },
          {
            type: 'Bugfix',
            text: 'What-if 在更新地图前校验推演结果，保留未迁移节点的 RUN 坐标，并区分时延缺失、链路中断和丢包概率。地理冲突与参数冲突会随推演结果显示。',
          },
          {
            type: 'Bugfix',
            text: '简体中文「边缘节点中断」预设现在直接返回经过校验的 HTTP 502 推演结果，并用中文说明网关提前响应时会跳过空壳变异。',
          },
          {
            type: 'Bugfix',
            text: 'AI 辅助编辑在生成修改方案时显示转圈动画和进度文字。开启减少动态效果后，进度文字仍然可见。',
          },
          {
            type: 'Feature',
            text: 'AI 辅助编辑更新了中英文文案，点击示例指令即可填入修改需求，并可在「修改预览」中查看当前值和修改后的值。「重新生成修改方案」会再次提交当前需求，「应用修改」将预览中的值写入表单。',
          },
          {
            type: 'Bugfix',
            text: '明确要求「基础延迟 200 ms、丢包率 5%」时，即使当前表单设为 HTTP 502，也会生成经过校验的延迟模式预览，并保留兼容设置。',
          },
        ],
      },
      {
        version: 'v2.3.2 - Next.js 16.5.3 安全更新、审计日志轮询与控制台可靠性改进',
        date: '2026 年 12 月 17 日',
        changes: [
          {
            type: 'Security',
            text: '将控制面升级至 Next.js 16.5.3（包含 v16.5.2 安全修复）与 eslint-config-next 16.5.3、@opennextjs/cloudflare 1.21.1，并在双仓库升级 Cloudflare Wrangler 至 4.175.0；同时修复开发依赖树中的 semver 安全公告（GHSA-rfgr-cjwv-66j6），双仓 npm audit 漏洞清零。',
          },
          {
            type: 'Bugfix',
            text: '修复审计日志页（/logs）6 秒自动刷新与页面切回事件取消慢速在途或手动请求的问题，改为请求完成后串行调度并稳定筛选栏排版与不透明下拉菜单对比度；同时在 Web RUN 读取上游响应体失败时保留真实网关状态码与执行结果遥测。',
          },
          {
            type: 'Bugfix',
            text: '优化 AgentSkillModal 弹窗视口高度滚动与剪贴板写入校验，仅在剪贴板写入成功后提示已复制，并在快速连点时即时清除旧反馈状态。',
          },
          {
            type: 'Tooling',
            text: '新增月度离线 DB-IP GeoIP 分片自动更新工作流并在限量解压后校验官方 SHA-1 与 MD5 哈希，统一双仓 Node.js 最低版本声明为 >=22.19.0，补充审计日志精确与分组故障过滤说明，并同步升级同主版本依赖（React 19.3.1、lucide-react 1.94.0、esbuild 0.28.2、Vite 8.4.4 与 @cloudflare/workers-types 5.20261216.1）。',
          },
        ],
      },
      {
        version: 'v2.3.1 - 正式版收口、全站双语覆盖与确定性测试',
        date: '2026 年 12 月 15 日',
        changes: [
          {
            type: 'Feature',
            text: '为 API 文档（/docs）、更新日志（/changelog）、隐私政策（/privacy）与服务条款（/terms）补齐英文与简体中文（EN / 简体中文）完整双语支持，同时保留服务端元数据、技术标识符与合规语义。',
          },
          {
            type: 'Feature',
            text: '在 LanguageProvider 中新增基于 window storage 事件的多标签页语言实时同步，支持 SSR 安全、监听器自动清理、非法值过滤及存储清空后的浏览器语言回退。',
          },
          {
            type: 'Bugfix',
            text: '移除首页与容量提示中的 Beta 标识，统一对外界面的 Panic Design 品牌命名，并将页脚版权空锚点替换为静态文本。',
          },
          {
            type: 'Tooling',
            text: '为网关数据面测试套件加入确定性默认 DoH 与测试上游 fetch Mock，彻底消除 CI 外网抖动，同时完整保留 DNS 与上游故障专项测试。',
          },
        ],
      },
      {
        version: 'v2.3.0 - 中英双语控制台（EN / 简体中文）与界面优化',
        date: '2026 年 12 月 15 日',
        changes: [
          {
            type: 'Feature',
            text: '在导航栏新增英文与简体中文（EN / 简体中文）切换，支持浏览器语言自动探测与 localStorage 持久化，覆盖核心控制台流程（首页、仪表盘、审计日志、账户菜单、世界地图、复盘面板、滚动审计事件流与智能体技能弹窗）。',
          },
          {
            type: 'Feature',
            text: '将 API 文档页中的 ASCII 示意图替换为响应式且支持无障碍语义的 W1 → W2 → W3 实验拓扑视图。',
          },
          {
            type: 'Bugfix',
            text: '将控制台滚动审计事件流（Rolling Audit Feed）与 6 级执行结果遥测（DROP_444、MUTATION:*、NO_FAULT_TRIGGERED、UPSTREAM_ERROR、PASSTHROUGH_UPSTREAM_ERROR）对齐，不再把未实际触发的丢包或变异策略归因到纯延迟事件；同时补全已签发 JWT 徽章、444 弹窗提示、复盘丢包计数及 Turnstile 客户端错误的中文翻译。',
          },
          {
            type: 'Bugfix',
            text: '优化首页指标栏的对称网格间距、精简标签及适配亮暗模式的提示气泡，统一导航栏品牌命名并改进移动端排版间距，修复审计日志“最常访问的目标主机”卡片中超长主机名溢出问题。',
          },
          {
            type: 'Tooling',
            text: '在双仓库升级同主版本依赖，包括 Next.js 16.5.1、@opennextjs/cloudflare 1.21.0、@modelcontextprotocol/server 2.5.0、Hono 4.13.27、jose 6.3.1、Vite 8.4.3 与 Vitest 5.1.2。',
          },
        ],
      },
      {
        version: 'v2.2.1 - 依赖安全更新',
        date: '2026 年 12 月 14 日',
        changes: [
          {
            type: 'Security',
            text: '将控制面与网关的 Vite 升级至 8.3.8、Rolldown 升级至 1.2.19，修复 Vite 开发服务器中的 CVE-2026-140097。',
          },
          {
            type: 'Tooling',
            text: '在双仓库将 Cloudflare Wrangler CLI 更新至 4.173.1。',
          },
        ],
      },
      {
        version: 'v2.2.0 - 执行结果遥测、远程 MCP 与安全加固',
        date: '2026 年 12 月 8 日',
        changes: [
          {
            type: 'Feature',
            text: '上线原生远程 Streamable HTTP MCP 端点（/api/mcp），提供混沌令牌管理、审计日志查询、故障矩阵资源与引导式韧性实验提示词。',
          },
          {
            type: 'Feature',
            text: '将目标 IP 地理定位迁移至通过 Cloudflare Workers Assets 托管的离线 DB-IP City Lite 分片，实现确定性的 W3 坐标解析。',
          },
          {
            type: 'Feature',
            text: '引入权威的 X-Chaos-Executed-Fault 网关响应头与确定性 6 级执行结果分类（DROP_444、MUTATION:*、latency、NO_FAULT_TRIGGERED、UPSTREAM_ERROR、PASSTHROUGH、PASSTHROUGH_UPSTREAM_ERROR）。',
          },
          {
            type: 'Feature',
            text: '更新审计日志汇总指标与控制台 Web RUN 复盘统计，将实际执行的故障次数与审计事件总数、令牌配置策略严格区分。',
          },
          {
            type: 'Feature',
            text: '将控制台模拟令牌视图替换为严格匹配真实 Schema 的令牌载荷预览 / 已解码 JWT 检查器，使延迟分布预览（Uniform、Normal、Spikes）与网关数学实现一致，并明晰首页指标口径说明。',
          },
          {
            type: 'Security',
            text: '在所有 GitHub 登录入口统一接入 Cloudflare Turnstile 校验，将控制台探测请求的 JWT 传输切换至 X-Chaos-Token 请求头，并启用 180 天目标留存期的审计日志定时清理任务。',
          },
          {
            type: 'Security',
            text: '在输出网关遥测前剥离上游注入的 x-panic-* 与 X-Chaos-* 诊断响应头，对 AIOps 输出强制施加地理坐标与非负延迟边界校验，并将上游请求失败与网关内部 500 异常彻底隔离。',
          },
          {
            type: 'Bugfix',
            text: '加固 Type Poisoning 对根级原始值、数组及特殊 JSON 属性名（如 __proto__）的处理，空响应体自动跳过 Unexpected EOF，并修复大写方括号 IPv6 主机解析问题。',
          },
          {
            type: 'Bugfix',
            text: '修复 Turnstile 校验错误、超时与延迟重置之间的状态串扰，规范 TOKEN_MINTED 审计记录的延迟语义，并确保签发期间修改表单草稿时仍可靠交付一次性完整 JWT。',
          },
        ],
      },
      {
        version: 'v2.1.0 - Agent Skills、网关防护与审计增强',
        date: '2026 年 11 月 19 日',
        changes: [
          {
            type: 'Feature',
            text: '发布 Agent Skill 安装示例，并在 /SKILL.md 提供完整接入指南。',
          },
          {
            type: 'Feature',
            text: '为审计日志与控制台补充空正文 HTTP 444 响应、策略直通、延迟、抖动、模拟丢包与响应变异视图。',
          },
          {
            type: 'Security',
            text: '为受保护路由增加账户状态校验，并完善账户删除后的配额处理逻辑。',
          },
          {
            type: 'Security',
            text: '在 Agent API 令牌签发流程中补充活跃令牌数量的二次检查。',
          },
          {
            type: 'Security',
            text: '新增 Isolate 本地撤销状态缓存、大小写不敏感的 Bearer 解析与网关 CORS 预检处理。',
          },
          {
            type: 'Security',
            text: '为审计 URL 与示例 Wrangler 配置增加凭据脱敏保护。',
          },
          {
            type: 'Bugfix',
            text: '通过全局 CSS 重置与定制暗色滚动条样式，消除 Windows Chromium 下 AIOps 假设推演与参数输入框的原生微调箭头及亚像素滚动条伪影。',
          },
          {
            type: 'Bugfix',
            text: '在网关探测失败时补充配额回退机制。',
          },
        ],
      },
      {
        version: 'v2.0.0 - Agent API、响应变异与网关安全',
        date: '2026 年 11 月',
        changes: [
          {
            type: 'Feature',
            text: '新增 Agent API，支持使用开发者 API 密钥签发实验令牌，服务端仅存储密钥的 SHA-256 哈希。',
          },
          {
            type: 'Feature',
            text: '新增基于 D1 的审计日志控制台，集中展示网关事件、Ray ID、入口 PoP 代码与故障详情。',
          },
          {
            type: 'Feature',
            text: '为受支持的响应新增三种变异模式：Unexpected EOF 文本截断、JSON Type Poisoning 类型污染与 Empty Shell 空壳 JSON 替换。',
          },
          {
            type: 'Feature',
            text: '新增确定性空正文 HTTP 444 响应，作为可观测的模拟丢包信号。',
          },
          {
            type: 'Feature',
            text: '支持双请求头边缘入口认证（X-Chaos-Token 与 Authorization: Bearer），并自动清除敏感请求头以防止凭据泄漏至上游。',
          },
          {
            type: 'Security',
            text: '通过独立的 CHAOS_JWT_SECRET 将 Web 会话鉴权与网关实验令牌签名彻底解耦。',
          },
          {
            type: 'Security',
            text: '转发前新增对目标域名 A 与 AAAA 记录的校验，拦截私网及其他受限地址。',
          },
          {
            type: 'Security',
            text: '删除账户时同步清除开发者 API 密钥凭据。',
          },
          {
            type: 'Bugfix',
            text: '迁移至数据库原子递减操作，消除配额回退中的并发竞态问题。',
          },
          {
            type: 'Bugfix',
            text: '对符合条件的响应变异实验请求 identity 编码，并妥善处理压缩上游响应体。',
          },
        ],
      },
      {
        version: 'v1.4.0 - 隐私政策、服务条款与控制台更新',
        date: '2026 年 6 月 6 日',
        changes: [
          {
            type: 'Feature',
            text: '发布托管服务的隐私政策与服务条款。',
          },
          {
            type: 'Feature',
            text: '在账户菜单中新增配额使用情况与重置时间展示。',
          },
          {
            type: 'Feature',
            text: '为网络错误、速率限制与凭据提示引入统一弹窗组件。',
          },
          {
            type: 'Bugfix',
            text: '修复依赖浏览器环境的组件水合（Hydration）不一致问题。',
          },
          {
            type: 'Bugfix',
            text: '优化 RUN 状态管理，并在重复执行前清理过期指令。',
          },
        ],
      },
      {
        version: 'v1.3.0 - 滥用防护与配额管理',
        date: '2026 年 6 月 4 日',
        changes: [
          {
            type: 'Feature',
            text: '集成 Cloudflare Turnstile，限制自动化滥用请求。',
          },
          {
            type: 'Feature',
            text: '为实验令牌签发增加每小时与每日配额上限。',
          },
          {
            type: 'Feature',
            text: '建立活跃令牌并发上限（单账户最多 5 个），并引入细粒度的自定义 TTL 有效期校验。',
          },
          {
            type: 'Bugfix',
            text: '改进 Turnstile 偶发加载失败后的重试处理。',
          },
          {
            type: 'Bugfix',
            text: '将配置生成流程与网关实验配额扣减逻辑解耦。',
          },
        ],
      },
      {
        version: 'v1.2.0 - AI 辅助配置与校验',
        date: '2026 年 6 月 2 日',
        changes: [
          {
            type: 'Feature',
            text: '接入 Cloudflare Workers AI，根据自然语言指令生成实验参数建议。',
          },
          {
            type: 'Feature',
            text: '新增对不安全或超出支持范围的 AI 请求拦截校验。',
          },
          {
            type: 'Feature',
            text: '新增 AI 假设推演功能，对比假设场景下的实验结果变化。',
          },
          {
            type: 'Bugfix',
            text: '新增响应 Schema 校验及冲突故障参数检测。',
          },
          {
            type: 'Bugfix',
            text: '优化请求中断时的 AI 自动填充状态处理。',
          },
        ],
      },
      {
        version: 'v1.1.0 - 拓扑视图与 LGPA 引擎',
        date: '2026 年 5 月 31 日',
        changes: [
          {
            type: 'Feature',
            text: '新增 TopoJSON 世界地图视图，直观呈现建模后的 W1、W2 与 W3 路径。',
          },
          {
            type: 'Feature',
            text: '引入基于延迟引导的邻近仲裁算法（LGPA），结合可用坐标与耗时建模候选 W2 节点。',
          },
          {
            type: 'Feature',
            text: '新增由实验参数驱动的终端输出与地图动画效果。',
          },
          {
            type: 'Bugfix',
            text: '改进拓扑视图中的节点标签排布位置。',
          },
          {
            type: 'Bugfix',
            text: '更新遥测解析逻辑，将上报的入口 PoP 位置准确展示为 W1。',
          },
        ],
      },
      {
        version: 'v1.0.0 - 控制面与边缘网关',
        date: '2026 年 5 月 29 日',
        changes: [
          {
            type: 'Feature',
            text: '实现签名实验 JWT，并基于 lucide-react 与 d3-geo 构建实验控制台。',
          },
          {
            type: 'Feature',
            text: '集成 Prisma 管理数据持久化访问。',
          },
          {
            type: 'Feature',
            text: '实现控制面策略管理与网关数据面请求执行分离架构。',
          },
          {
            type: 'Feature',
            text: '基于 NextAuth.js 接入 GitHub OAuth 登录。',
          },
          {
            type: 'Feature',
            text: '在请求路径上支持 HTTP 状态码故障注入与类 L4 网络降级模拟。',
          },
          {
            type: 'Feature',
            text: '借助 OpenNext 将控制面迁移部署至 Cloudflare Workers。',
          },
        ],
      },
    ],
  },
};
