import type { Language } from './index';

export type ChangeType = 'Feature' | 'Bugfix' | 'Security' | 'Tooling';

interface ChangelogEntry {
  type: ChangeType;
  text: string;
  reference?: { label: string; href: string };
}

interface ChangelogRelease {
  version: string;
  title: string;
  date: string;
  changes: readonly ChangelogEntry[];
}

interface ChangelogLocaleData {
  title: string;
  viewSource: string;
  reportIssue: string;
  typeLabels: Readonly<Record<ChangeType, string>>;
  releases: readonly ChangelogRelease[];
}

export const CHANGELOG_SOURCE_URL = "https://github.com/AndrewWangDev/Panic_Design";
export const CHANGELOG_ISSUES_URL = "https://github.com/AndrewWangDev/Panic_Design/issues";

export const CHANGELOG_CONTENT: Readonly<Record<Language, ChangelogLocaleData>> = {
  en: {
    title: "Changelog",
    viewSource: "View source",
    reportIssue: "Report issue",
    typeLabels: {"Feature":"Feature","Bugfix":"Bugfix","Security":"Security","Tooling":"Tooling"},
    releases: [
      {
        version: "v2.4.1",
        title: "Security hardening, atomic token lifecycle, and self-hosting alignment",
        date: "December 23, 2026",
        changes: [
          {
            type: "Security",
            text: "Hardened target-host SSRF validation across the control plane and gateway with canonical IPv4/IPv6/port parsing, self-hosted gateway domain blocking, and validated outbound URL construction, while rejecting tokens from deleted accounts during gateway revocation checks and enforcing active-account session validation.",
            reference: { label: "Engineering notes", href: "https://github.com/AndrewWangDev/Panic_Design/blob/main/docs/engineering.md" },
          },
          {
            type: "Bugfix",
            text: "Unified active token slot accounting across Web, REST, MCP, and user stats using native D1 atomic batches for quota, minting, revocation, API key rotation, and account deletion so rotated-salt tokens no longer occupy active slots.",
          },
          {
            type: "Bugfix",
            text: "Improved Dashboard and audit reliability: separated gateway fault outcomes from control-plane errors during RUN probes, fixed Custom TTL editing, world map coordinate guards, rolling log refocusing, audit search debouncing, and AI autofill validation.",
          },
          {
            type: "Tooling",
            text: "Centralized DATA_PLANE_URL configuration across Dashboard probes, REST examples, and MCP outputs with fail-closed validation, updated the mysql2 transitive override to ^3.27.0, and documented dual-Worker shared-D1 local development and self-hosting.",
            reference: { label: "API Docs", href: "/docs" },
          },
        ],
      },
      {
        version: "v2.4.0",
        title: "Copy docs for AI, account modal clarity, and sign-in prompt fix",
        date: "December 22, 2026",
        changes: [
          {
            type: "Feature",
            text: "Added a \"Copy text to ask AI\" action to the API Docs header so developers can copy a localized technical summary and prompt for their AI assistant, with a manual-copy fallback when clipboard access fails.",
            reference: { label: "API Docs", href: "/docs" },
          },
          {
            type: "Feature",
            text: "Added a \"Report issue\" link alongside \"View source\" on Changelog, and refined the Delete Account confirmation modal with a clearer bilingual checklist and a direct Privacy Policy link.",
            reference: { label: "Privacy Policy", href: "/privacy" },
          },
          {
            type: "Bugfix",
            text: "Unauthenticated clicks on \"Generate change proposal\" in AI-assisted editing now open the sign-in prompt modal as expected.",
          },
        ],
      },
      {
        version: "v2.3.4",
        title: "Animated topology diagram and responsive UI polish",
        date: "December 22, 2026",
        changes: [
          {
            type: "Feature",
            text: "API Docs animate request and response flow across the W1 → W2 → W3 experiment topology and adapt tables and split panels cleanly to tablets and phones.",
            reference: { label: "API Docs", href: "/docs" },
          },
          {
            type: "Feature",
            text: "Custom dropdowns, navigation menus, and modal dialogs support full keyboard navigation, visible focus rings, Escape dismissal, and clearer light-mode contrast across the console.",
          },
          {
            type: "Bugfix",
            text: "Replaced browser alert and confirm popups with inline error banners and a two-step confirmation before revoking a Developer API Key. Clipboard actions report failures instead of falsely showing copied.",
          },
          {
            type: "Bugfix",
            text: "Audit Logs separate fetch failures from empty states with an inline retry action, unify source labels across filters and rows, and allow clicking any Ray ID to copy the full value.",
          },
        ],
      },
      {
        version: "v2.3.3",
        title: "What-if and AI-assisted editing",
        date: "December 21, 2026",
        changes: [
          {
            type: "Bugfix",
            text: "What-if uses the latest available RUN. Late results are discarded after a new RUN or cancellation. The map distinguishes unknown latency, blocked paths, and packet-loss probability.",
          },
          {
            type: "Feature",
            text: "AI-assisted editing shows a spinner and progress text while generating a proposal. English and Simplified Chinese examples fill the request field. Compare the values before and after, then regenerate or apply the proposal.",
          },
          {
            type: "Bugfix",
            text: "The Simplified Chinese Edge Node Outage preset forecasts an HTTP 502 and explains why the early response skips Empty Shell.",
          },
          {
            type: "Bugfix",
            text: "The 200 ms base latency and 5% packet loss example previews latency mode even when the current form uses HTTP 502. Compatible settings are preserved.",
          },
        ],
      },
      {
        version: "v2.3.2",
        title: "Audit Logs and RUN reliability",
        date: "December 17, 2026",
        changes: [
          {
            type: "Bugfix",
            text: "Background refresh keeps active Audit Logs queries running. API Docs explain exact fault matches such as DROP_444 and grouped queries such as latency.",
            reference: { label: "API Docs", href: "/docs" },
          },
          {
            type: "Bugfix",
            text: "If a RUN response body is interrupted, the Dashboard preserves the gateway status and any execution details already received and marks the result as incomplete.",
          },
          {
            type: "Security",
            text: "Updated the control plane to Next.js 16.5.3, which includes the December 2026 security fixes.",
            reference: { label: "Next.js security advisory", href: "https://nextjs.org/blog/december-2026-security-release" },
          },
          {
            type: "Tooling",
            text: "A monthly workflow checks for updates to offline DB-IP data.",
            reference: { label: "Engineering notes", href: "https://github.com/AndrewWangDev/Panic_Design/blob/main/docs/engineering.md#offline-geoip-lookup" },
          },
        ],
      },
      {
        version: "v2.3.1",
        title: "Bilingual documentation and language sync",
        date: "December 15, 2026",
        changes: [
          {
            type: "Feature",
            text: "API Docs, Changelog, Privacy Policy, and Terms of Service are available in English and Simplified Chinese.",
          },
          {
            type: "Feature",
            text: "Changing the language updates other open console tabs.",
          },
        ],
      },
      {
        version: "v2.3.0",
        title: "Bilingual console and experiment topology",
        date: "December 15, 2026",
        changes: [
          {
            type: "Feature",
            text: "Switch between English and Simplified Chinese across the homepage, Dashboard, Audit Logs, and account menu. The console remembers your preference.",
          },
          {
            type: "Feature",
            text: "API Docs show the W1 → W2 → W3 experiment topology in a layout that adapts to narrow screens.",
          },
          {
            type: "Bugfix",
            text: "Audit Logs wrap long target hostnames. The Dashboard feed distinguishes applied faults from delay-only requests.",
          },
        ],
      },
      {
        version: "v2.2.1",
        title: "Development tooling security update",
        date: "December 14, 2026",
        changes: [
          {
            type: "Security",
            text: "The control plane and gateway updated Vite to 8.3.8 and Rolldown to 1.2.19 to address CVE-2026-140097 in the Vite development server.",
            reference: { label: "Vite security advisory", href: "https://github.com/vitejs/vite/security/advisories/GHSA-p4f5-76q4-ffq7" },
          },
        ],
      },
      {
        version: "v2.2.0",
        title: "Remote MCP and experiment outcomes",
        date: "December 8, 2026",
        changes: [
          {
            type: "Feature",
            text: "The remote MCP endpoint at /api/mcp supports experiment token management, audit queries, and fault references.",
            reference: { label: "API Docs", href: "/docs" },
          },
          {
            type: "Feature",
            text: "Gateway responses and audit summaries distinguish applied faults, requests forwarded without injection, and upstream failures. A probabilistic loss hit returns HTTP 444 and is recorded as DROP_444. Direct HTTP 444 injection is recorded as 444.",
            reference: { label: "API Docs", href: "/docs" },
          },
          {
            type: "Feature",
            text: "Offline DB-IP data provides target IP coordinates when available. The Dashboard also shows the experiment settings in the token payload preview.",
          },
          {
            type: "Security",
            text: "Scheduled audit cleanup targets a 180-day retention period and processes expired records in batches.",
            reference: { label: "Privacy Policy", href: "/privacy" },
          },
        ],
      },
      {
        version: "v2.1.0",
        title: "Agent Skills and Gateway safeguards",
        date: "November 19, 2026",
        changes: [
          {
            type: "Feature",
            text: "Published install examples and the Agent Skill setup guide.",
            reference: { label: "Agent Skill guide", href: "/SKILL.md" },
          },
          {
            type: "Feature",
            text: "The Dashboard and Audit Logs show simulated loss, latency, jitter, response mutation, and policy passthrough.",
          },
          {
            type: "Security",
            text: "Added account-state checks and credential redaction for audit URLs. Gateway token revocation uses bounded caching.",
            reference: { label: "Engineering notes", href: "https://github.com/AndrewWangDev/Panic_Design/blob/main/docs/engineering.md#token-revocation" },
          },
        ],
      },
      {
        version: "v2.0.0",
        title: "Agent API and response mutation",
        date: "November 2026",
        changes: [
          {
            type: "Feature",
            text: "Mint experiment tokens with a Developer API Key and use Ray IDs in Audit Logs to correlate requests with gateway events.",
          },
          {
            type: "Feature",
            text: "Use Unexpected EOF, Type Poisoning, or Empty Shell on supported responses. The direct 444 mode returns an empty HTTP 444 response as an observable loss signal.",
            reference: { label: "API Docs", href: "/docs" },
          },
          {
            type: "Security",
            text: "The gateway checks destinations before forwarding and strips experiment credentials from upstream requests. Deleting an account revokes its Developer API Key.",
            reference: { label: "Privacy Policy", href: "/privacy" },
          },
        ],
      },
      {
        version: "v1.4.0",
        title: "Privacy, terms, and account quotas",
        date: "June 6, 2026",
        changes: [
          {
            type: "Feature",
            text: "Published the hosted service's Privacy Policy and Terms of Service.",
            reference: { label: "Terms of Service", href: "/terms" },
          },
          {
            type: "Feature",
            text: "The account menu shows quota usage and reset times.",
          },
          {
            type: "Bugfix",
            text: "The Dashboard clears stale instructions before repeat runs and gives clearer feedback on network errors and rate limits.",
          },
        ],
      },
      {
        version: "v1.3.0",
        title: "Experiment token quotas and expiry",
        date: "June 4, 2026",
        changes: [
          {
            type: "Feature",
            text: "Added hourly and daily issuance limits, up to five active experiment tokens per account, and support for custom expiry.",
          },
          {
            type: "Security",
            text: "Added Cloudflare Turnstile to help limit automated abuse.",
          },
        ],
      },
      {
        version: "v1.2.0",
        title: "AI configuration and What-if",
        date: "June 2, 2026",
        changes: [
          {
            type: "Feature",
            text: "Describe an experiment in natural language to get proposed settings and explore hypothetical outcomes with AI What-if.",
          },
          {
            type: "Feature",
            text: "Added validation for unsupported requests and conflicting fault settings.",
          },
        ],
      },
      {
        version: "v1.1.0",
        title: "Experiment topology and LGPA",
        date: "May 31, 2026",
        changes: [
          {
            type: "Feature",
            text: "The map shows the modeled W1, W2, and W3 path and uses available coordinates and timing data to estimate a candidate W2 gateway location.",
          },
        ],
      },
      {
        version: "v1.0.0",
        title: "Experiment console and gateway",
        date: "May 29, 2026",
        changes: [
          {
            type: "Feature",
            text: "Sign in with GitHub to configure experiments and issue expiring tokens from the Dashboard.",
          },
          {
            type: "Feature",
            text: "The gateway simulates HTTP faults and transport degradation on eligible requests.",
          },
        ],
      },
    ],
  },
  'zh-CN': {
    title: "更新日志",
    viewSource: "查看源码",
    reportIssue: "报告问题",
    typeLabels: {"Feature":"功能","Bugfix":"修复","Security":"安全","Tooling":"工具"},
    releases: [
      {
        version: "v2.4.1",
        title: "安全加固、原子令牌生命周期与自托管一致性",
        date: "2026 年 12 月 23 日",
        changes: [
          {
            type: "Security",
            text: "在控制面与网关同步强化目标主机 SSRF 校验，支持规范化 IPv4/IPv6 与端口解析、自托管网关自身域名拦截及出站 URL 二次校验；网关撤销检查同步拒绝已删除账户的令牌，并加强有效账户会话校验。",
            reference: { label: "工程说明", href: "https://github.com/AndrewWangDev/Panic_Design/blob/main/docs/engineering.zh-CN.md" },
          },
          {
            type: "Bugfix",
            text: "统一 Web、REST、MCP 与用户统计中的活跃令牌判定，并通过原生 D1 原子批处理执行配额扣减、签发、撤销、API 密钥轮换与账户删除，避免旧盐值令牌继续占用活跃槽位。",
          },
          {
            type: "Bugfix",
            text: "提升仪表盘与审计日志可靠性：在 RUN 探针中区分网关故障注入与控制面错误，修复自定义 TTL 输入、世界地图坐标防护、滚动日志切回刷新、审计搜索防抖及 AI 辅助编辑校验。",
          },
          {
            type: "Tooling",
            text: "统一仪表盘探针、REST 示例与 MCP 输出中的 DATA_PLANE_URL 配置并在非法配置时严格报错，升级 mysql2 传递依赖覆写至 ^3.27.0，并补齐双 Worker 共享本地 D1 开发与自托管文档。",
            reference: { label: "API 文档", href: "/docs" },
          },
        ],
      },
      {
        version: "v2.4.0",
        title: "文档一键问 AI、账户弹窗优化与登录引导修复",
        date: "2026 年 12 月 22 日",
        changes: [
          {
            type: "Feature",
            text: "API 文档标题区新增「复制内容，去问 AI」按钮，可按当前界面语言一键复制官方技术摘要与提问引导，并在剪贴板不可用时提供可手动选中的降级文本区。",
            reference: { label: "API 文档", href: "/docs" },
          },
          {
            type: "Feature",
            text: "更新日志页面在「查看源码」旁新增「报告问题」入口；优化「删除账户」确认弹窗的双语清单说明并补充隐私政策直达链接。",
            reference: { label: "隐私政策", href: "/privacy" },
          },
          {
            type: "Bugfix",
            text: "修复未登录状态下点击 AI 辅助编辑「生成修改方案」时未弹出登录提示窗口的问题。",
          },
        ],
      },
      {
        version: "v2.3.4",
        title: "动态拓扑图与多端界面优化",
        date: "2026 年 12 月 22 日",
        changes: [
          {
            type: "Feature",
            text: "API 文档中的 W1 → W2 → W3 实验拓扑图以动态流向区分请求与响应，表格和双栏布局同步适配平板与手机窄屏。",
            reference: { label: "API 文档", href: "/docs" },
          },
          {
            type: "Feature",
            text: "全站自定义下拉框、导航菜单和弹窗支持完整键盘导航、清晰焦点轮廓、Escape 关闭，并全面提升亮色模式对比度。",
          },
          {
            type: "Bugfix",
            text: "将浏览器原生弹窗替换为页内错误提示与开发者 API 密钥撤销二次确认；剪贴板复制失败时如实提示，不再误报已复制。",
          },
          {
            type: "Bugfix",
            text: "审计日志区分加载失败与空状态并提供页内重试，统一筛选与列表中的来源文案，支持点击复制完整 Ray ID。",
          },
        ],
      },
      {
        version: "v2.3.3",
        title: "What-if 与 AI 辅助编辑",
        date: "2026 年 12 月 21 日",
        changes: [
          {
            type: "Bugfix",
            text: "What-if 使用最近一次可用的 RUN。启动新 RUN 或取消后，旧结果不会覆盖当前视图。地图区分未知时延、链路中断和丢包概率。",
          },
          {
            type: "Feature",
            text: "AI 辅助编辑在生成方案时显示转圈动画和进度文字。中英文示例可填入修改需求。你可以比较修改前后的值，再重新生成或应用方案。",
          },
          {
            type: "Bugfix",
            text: "简体中文「边缘节点中断」预设会推演 HTTP 502，并说明网关提前响应时为何跳过空壳变异。",
          },
          {
            type: "Bugfix",
            text: "使用「基础延迟 200 ms、丢包率 5%」示例时，即使当前表单选的是 HTTP 502，也会生成延迟模式预览并保留兼容设置。",
          },
        ],
      },
      {
        version: "v2.3.2",
        title: "审计日志与 RUN 可靠性",
        date: "2026 年 12 月 17 日",
        changes: [
          {
            type: "Bugfix",
            text: "后台刷新不会打断正在执行的审计日志查询。API 文档说明如何用 DROP_444 精确筛选，以及如何用 latency 按策略结果分组筛选。",
            reference: { label: "API 文档", href: "/docs" },
          },
          {
            type: "Bugfix",
            text: "RUN 响应正文中断时，仪表盘保留已收到的网关状态和执行信息，并标记结果不完整。",
          },
          {
            type: "Security",
            text: "控制面更新至 Next.js 16.5.3，包含 2026 年 12 月安全修复。",
            reference: { label: "Next.js 安全公告", href: "https://nextjs.org/blog/december-2026-security-release" },
          },
          {
            type: "Tooling",
            text: "仓库工作流每月检查离线 DB-IP 数据更新。",
            reference: { label: "工程说明", href: "https://github.com/AndrewWangDev/Panic_Design/blob/main/docs/engineering.zh-CN.md#离线-geoip-查询" },
          },
        ],
      },
      {
        version: "v2.3.1",
        title: "双语文档与语言同步",
        date: "2026 年 12 月 15 日",
        changes: [
          {
            type: "Feature",
            text: "API 文档、更新日志、隐私政策和服务条款均支持英文与简体中文。",
          },
          {
            type: "Feature",
            text: "切换语言后，其他已打开的控制台标签页会同步更新。",
          },
        ],
      },
      {
        version: "v2.3.0",
        title: "双语控制台与实验拓扑",
        date: "2026 年 12 月 15 日",
        changes: [
          {
            type: "Feature",
            text: "首页、仪表盘、审计日志和账户菜单支持中英文切换。控制台会记住所选语言。",
          },
          {
            type: "Feature",
            text: "API 文档展示 W1 → W2 → W3 实验拓扑，并适配窄屏。",
          },
          {
            type: "Bugfix",
            text: "审计日志会折行显示较长的目标主机名。仪表盘的审计事件流区分实际注入和仅执行延迟的请求。",
          },
        ],
      },
      {
        version: "v2.2.1",
        title: "开发工具安全更新",
        date: "2026 年 12 月 14 日",
        changes: [
          {
            type: "Security",
            text: "控制面与网关将 Vite 更新至 8.3.8、Rolldown 更新至 1.2.19，修复 Vite 开发服务器中的 CVE-2026-140097。",
            reference: { label: "Vite 安全公告", href: "https://github.com/vitejs/vite/security/advisories/GHSA-p4f5-76q4-ffq7" },
          },
        ],
      },
      {
        version: "v2.2.0",
        title: "远程 MCP 与实验结果",
        date: "2026 年 12 月 8 日",
        changes: [
          {
            type: "Feature",
            text: "远程 MCP 端点 /api/mcp 支持管理实验令牌、查询审计记录和查阅故障说明。",
            reference: { label: "API 文档", href: "/docs" },
          },
          {
            type: "Feature",
            text: "网关响应与审计汇总区分实际注入、未注入即转发的请求和上游失败。概率丢包命中时返回 HTTP 444，审计类型为 DROP_444。直接注入 HTTP 444 时，审计类型为 444。",
            reference: { label: "API 文档", href: "/docs" },
          },
          {
            type: "Feature",
            text: "离线 DB-IP 数据在有记录时提供目标 IP 坐标。仪表盘还可通过令牌载荷预览查看实验配置。",
          },
          {
            type: "Security",
            text: "审计日志的目标留存期为 180 天，定时任务按批次清理过期记录。",
            reference: { label: "隐私政策", href: "/privacy" },
          },
        ],
      },
      {
        version: "v2.1.0",
        title: "Agent Skills 与网关防护",
        date: "2026 年 11 月 19 日",
        changes: [
          {
            type: "Feature",
            text: "发布 Agent Skill 安装示例和接入指南。",
            reference: { label: "Agent Skill 指南", href: "/SKILL.md" },
          },
          {
            type: "Feature",
            text: "仪表盘和审计日志可查看模拟丢包、延迟、抖动、响应变异和策略直通。",
          },
          {
            type: "Security",
            text: "新增账户状态校验与审计 URL 凭据脱敏。网关使用有时限的缓存检查令牌撤销状态。",
            reference: { label: "工程说明", href: "https://github.com/AndrewWangDev/Panic_Design/blob/main/docs/engineering.zh-CN.md#令牌撤销" },
          },
        ],
      },
      {
        version: "v2.0.0",
        title: "Agent API 与响应变异",
        date: "2026 年 11 月",
        changes: [
          {
            type: "Feature",
            text: "可使用开发者 API 密钥签发实验令牌，并用审计日志中的 Ray ID 关联实验请求与网关事件。",
          },
          {
            type: "Feature",
            text: "受支持的响应可使用 Unexpected EOF、类型污染或空壳变异。直接 444 模式返回空正文 HTTP 444，作为可观测的丢包信号。",
            reference: { label: "API 文档", href: "/docs" },
          },
          {
            type: "Security",
            text: "网关在转发前检查目标，并从上游请求中移除实验凭据。删除账户会撤销该账户的开发者 API 密钥。",
            reference: { label: "隐私政策", href: "/privacy" },
          },
        ],
      },
      {
        version: "v1.4.0",
        title: "隐私、条款与账户配额",
        date: "2026 年 6 月 6 日",
        changes: [
          {
            type: "Feature",
            text: "发布托管服务的隐私政策和服务条款。",
            reference: { label: "服务条款", href: "/terms" },
          },
          {
            type: "Feature",
            text: "账户菜单显示配额用量和重置时间。",
          },
          {
            type: "Bugfix",
            text: "仪表盘在重复运行前清除旧指令，并为网络错误和速率限制提供提示。",
          },
        ],
      },
      {
        version: "v1.3.0",
        title: "实验令牌额度与有效期",
        date: "2026 年 6 月 4 日",
        changes: [
          {
            type: "Feature",
            text: "新增每小时和每日签发配额，单个账户最多同时持有五个活跃实验令牌，并支持自定义有效期。",
          },
          {
            type: "Security",
            text: "引入 Cloudflare Turnstile，帮助限制自动化滥用。",
          },
        ],
      },
      {
        version: "v1.2.0",
        title: "AI 辅助配置与 What-if",
        date: "2026 年 6 月 2 日",
        changes: [
          {
            type: "Feature",
            text: "使用自然语言获取实验参数建议，并通过 AI What-if 推演假设场景下的结果。",
          },
          {
            type: "Feature",
            text: "新增对超出支持范围的请求和冲突故障参数的校验。",
          },
        ],
      },
      {
        version: "v1.1.0",
        title: "实验拓扑与 LGPA",
        date: "2026 年 5 月 31 日",
        changes: [
          {
            type: "Feature",
            text: "地图展示 W1、W2 和 W3 的模拟路径，并根据可用坐标和耗时估算候选 W2 网关位置。",
          },
        ],
      },
      {
        version: "v1.0.0",
        title: "实验控制台与网关",
        date: "2026 年 5 月 29 日",
        changes: [
          {
            type: "Feature",
            text: "使用 GitHub 登录后，可在仪表盘配置实验并签发有时限的令牌。",
          },
          {
            type: "Feature",
            text: "网关可对符合策略的请求模拟 HTTP 故障和传输降级。",
          },
        ],
      },
    ],
  },
};
