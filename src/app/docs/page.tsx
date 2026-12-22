"use client";

import React, { useEffect, useRef, useState } from 'react';
import { Microscope, CheckCircle2, Terminal, Code2, ShieldCheck, Activity, Globe, Route, Server, Copy, Check } from 'lucide-react';
import { useLanguage } from '@/components/LanguageProvider';
import { type CopyFeedbackState, createCopyFeedbackController } from '@/lib/clipboard';
import { DOCS_ASK_AI_CONTENT } from '@/lib/docsAskAi';
import styles from './docs.module.css';

const TOPOLOGY_NODES = {
  en: [
    { id: 'W1', icon: Globe, title: 'Edge ingress', detail: 'Client requests enter the Panic Design Gateway.' },
    { id: 'W2', icon: Route, title: 'Proxy stage', detail: 'LGPA models the location of this hop.' },
    { id: 'W3', icon: Server, title: 'Target host', detail: 'Your backend receives forwarded requests.' },
  ],
  'zh-CN': [
    { id: 'W1', icon: Globe, title: '边缘入口', detail: '客户端请求由此进入 Panic Design 网关。' },
    { id: 'W2', icon: Route, title: '代理阶段', detail: 'LGPA 负责建模该中转跳的位置。' },
    { id: 'W3', icon: Server, title: '目标主机', detail: '你的后端服务接收网关转发的请求。' },
  ],
} as const;

const TOPOLOGY_COPY = {
  en: {
    caption: 'Experiment topology',
    legendAria: 'Traffic flow directions',
    request: 'Request',
    response: 'Response',
    requestRoute: 'W1 → W3',
    responseRoute: 'W3 → W1',
  },
  'zh-CN': {
    caption: '实验拓扑',
    legendAria: '流量方向图例',
    request: '请求',
    response: '响应',
    requestRoute: 'W1 → W3',
    responseRoute: 'W3 → W1',
  },
} as const;

const LGPA_PHASES = {
  en: [
    { title: 'Phase 1: Model Endpoints', desc: 'Use the ingress PoP and the approximate target-IP location as model endpoints.' },
    { title: 'Phase 2: Geodesic Linear Interpolation', desc: 'Compute virtual W2 coordinate via fractional latency alpha factor.' },
    { title: 'Phase 3: Distance Perimeter Check', desc: 'Compare the interpolated position with the 15 candidate nodes using geodesic distance.' },
    { title: 'Phase 4: Vector Angle Arbitration', desc: 'Use the path bearing when nearby candidates have similar distances.' },
    { title: 'Phase 5: Modeled W2', desc: 'Display the selected candidate as the modeled W2 node.' },
  ],
  'zh-CN': [
    { title: '阶段 1：确定建模端点', desc: '以入口 PoP 坐标和目标 IP 的近似地理位置作为路径建模端点。' },
    { title: '阶段 2：大圆线性插值', desc: '依据延迟比例系数 alpha 计算虚拟 W2 坐标。' },
    { title: '阶段 3：球面距离筛查', desc: '使用大圆距离将插值坐标与 15 个候选节点逐一比对。' },
    { title: '阶段 4：向量方位角仲裁', desc: '当附近多个候选节点距离接近时，结合路径方位角进行仲裁。' },
    { title: '阶段 5：输出建模 W2', desc: '将选出的候选节点作为建模后的 W2 节点展示在拓扑图中。' },
  ],
} as const;

export default function Docs() {
  const { language } = useLanguage();
  const isZh = language === 'zh-CN';
  const topologyNodes = TOPOLOGY_NODES[language];
  const topologyCopy = TOPOLOGY_COPY[language];
  const lgpaPhases = LGPA_PHASES[language];
  const askAiCopy = DOCS_ASK_AI_CONTENT[language];

  const [activeSection, setActiveSection] = useState('auth');
  const [askAiCopyState, setAskAiCopyState] = useState<CopyFeedbackState>(null);

  const authRef = useRef<HTMLDivElement>(null);
  const injectionRef = useRef<HTMLDivElement>(null);
  const askAiControllerRef = useRef<ReturnType<typeof createCopyFeedbackController> | null>(null);
  const fallbackTextareaRef = useRef<HTMLTextAreaElement>(null);

  const isAskAiCopied = askAiCopyState?.key === language && askAiCopyState.status === 'copied';
  const isAskAiFailed = askAiCopyState?.key === language && askAiCopyState.status === 'failed';

  useEffect(() => {
    askAiControllerRef.current?.cancel();
  }, [language]);

  useEffect(() => {
    return () => {
      askAiControllerRef.current?.cancel();
    };
  }, []);

  const handleCopyAskAi = () => {
    if (askAiControllerRef.current === null) {
      askAiControllerRef.current = createCopyFeedbackController(
        setAskAiCopyState,
        undefined,
        { copiedResetMs: 2000, failedResetMs: null }
      );
    }
    void askAiControllerRef.current.copy(askAiCopy.prompt, language);
  };

  useEffect(() => {
    const handleScroll = () => {
      const injRect = injectionRef.current?.getBoundingClientRect();

      // The right-side sticky container aligns at top: 100px.
      // The internal offset to the first line of code is 61px (37px header + 24px padding).
      // So 'payload = {' is at exactly 161px from the viewport top.
      // Switch the code block to 'injection' EXACTLY when the left title comes to 161px.
      if (injRect && injRect.top <= 161) {
        setActiveSection('injection');
      } else {
        setActiveSection('auth');
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    handleScroll(); // Initial check
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  return (
    <div className={styles.page} style={{ backgroundColor: 'var(--bg)', color: 'var(--text-primary)', fontFamily: 'Inter, sans-serif', minHeight: '100vh', paddingBottom: '120px' }}>

      {/* 1. Global Hero Section (Aligned with Dashboard) */}
      <div className={styles.hero}>
        <div className={styles.heroHeader}>
          <div className={styles.heroIntro}>
            <h1 className={styles.heroTitle}>
              {isZh ? 'API 文档' : 'API Documentation'}
            </h1>
            <p className={styles.heroSubtitle}>
              {isZh
                ? '目标后端服务无需安装 Agent、SDK 或修改业务代码；将待测 HTTP 请求路由至网关并携带实验令牌即可。'
                : 'No agent, SDK, or backend code changes are required on your target service; route selected HTTP test traffic through the Gateway with a chaos token.'}
            </p>
          </div>

          <div className={styles.heroAskAi}>
            <button
              type="button"
              className={styles.askAiBtn}
              data-copied={isAskAiCopied ? 'true' : 'false'}
              onClick={handleCopyAskAi}
            >
              <span className={styles.askAiBtnLayers}>
                <span
                  className={styles.askAiBtnLayer}
                  data-visible={isAskAiCopied ? 'false' : 'true'}
                  aria-hidden={isAskAiCopied}
                >
                  <Copy size={15} strokeWidth={1.75} aria-hidden="true" />
                  <span>{askAiCopy.buttonLabel}</span>
                </span>
                <span
                  className={styles.askAiBtnLayer}
                  data-visible={isAskAiCopied ? 'true' : 'false'}
                  aria-hidden={!isAskAiCopied}
                >
                  <Check size={15} strokeWidth={2} aria-hidden="true" />
                  <span>{askAiCopy.copiedLabel}</span>
                </span>
              </span>
            </button>
            <p className={styles.askAiHint}>{askAiCopy.helperText}</p>
            <span className={styles.srOnly} role="status" aria-live="polite">
              {isAskAiCopied ? askAiCopy.copiedAnnouncement : isAskAiFailed ? askAiCopy.failedNotice : ''}
            </span>
          </div>
        </div>

        {isAskAiFailed && (
          <div className={styles.askAiFallback} role="region" aria-label={askAiCopy.textareaLabel}>
            <div className={styles.askAiFallbackHeader}>
              <span className={styles.askAiFallbackNotice}>{askAiCopy.failedNotice}</span>
              <div className={styles.askAiFallbackActions}>
                <button
                  type="button"
                  className={styles.askAiFallbackActionBtn}
                  onClick={() => {
                    fallbackTextareaRef.current?.focus();
                    fallbackTextareaRef.current?.select();
                  }}
                >
                  {askAiCopy.selectAllLabel}
                </button>
                <button
                  type="button"
                  className={styles.askAiFallbackActionBtn}
                  onClick={() => {
                    askAiControllerRef.current?.cancel();
                  }}
                >
                  {askAiCopy.dismissLabel}
                </button>
              </div>
            </div>
            <textarea
              ref={fallbackTextareaRef}
              className={styles.askAiFallbackTextarea}
              readOnly
              value={askAiCopy.prompt}
              aria-label={askAiCopy.textareaLabel}
              rows={7}
              onFocus={(e) => e.currentTarget.select()}
            />
          </div>
        )}

        <figure className={styles.topology} aria-labelledby="experiment-topology">
          <div className={styles.topologyHeader}>
            <figcaption id="experiment-topology" className={styles.topologyCaption}>
              {topologyCopy.caption}
            </figcaption>
            <div className={styles.topologyLegend} aria-label={topologyCopy.legendAria}>
              <span className={styles.legendItem} data-direction="request">
                <span className={styles.legendSwatch} aria-hidden="true" />
                <span>{topologyCopy.request}</span>
                <span className={styles.legendRoute}>{topologyCopy.requestRoute}</span>
              </span>
              <span className={styles.legendItem} data-direction="response">
                <span className={styles.legendSwatch} aria-hidden="true" />
                <span>{topologyCopy.response}</span>
                <span className={styles.legendRoute}>{topologyCopy.responseRoute}</span>
              </span>
            </div>
          </div>

          <div className={styles.topologyTrack} role="list">
            {topologyNodes.map(({ id, icon: Icon, title, detail }, index) => (
              <React.Fragment key={id}>
                <div className={styles.topologyNode} data-node={id} role="listitem">
                  <div className={styles.nodeHeader}>
                    <span className={styles.nodeIcon} aria-hidden="true"><Icon size={20} strokeWidth={1.65} /></span>
                    <span className={styles.nodeId}>{id}</span>
                  </div>
                  <div className={styles.nodeTitle}>{title}</div>
                  <p className={styles.nodeDetail}>{detail}</p>
                </div>

                {index < topologyNodes.length - 1 && (
                  <div
                    className={styles.topologyConnector}
                    data-segment={index === 0 ? 'w1-w2' : 'w2-w3'}
                    aria-hidden="true"
                  >
                    <div className={styles.flowLane} data-direction="request">
                      <span className={styles.flowLabel}>{topologyCopy.request}</span>
                      <span className={styles.flowRail}>
                        <span className={styles.flowTrack} />
                        <svg className={styles.flowArrow} width="10" height="10" viewBox="0 0 10 10">
                          <path
                            d="M2.5 1.5L7.5 5L2.5 8.5"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.75"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      </span>
                    </div>

                    <div className={styles.flowLane} data-direction="response">
                      <span className={styles.flowRail}>
                        <svg className={styles.flowArrow} width="10" height="10" viewBox="0 0 10 10">
                          <path
                            d="M7.5 1.5L2.5 5L7.5 8.5"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.75"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                        <span className={styles.flowTrack} />
                      </span>
                      <span className={styles.flowLabel}>{topologyCopy.response}</span>
                    </div>
                  </div>
                )}
              </React.Fragment>
            ))}
          </div>
        </figure>
      </div>

      {/* 2. Split-Pane Layout */}
      <div className={styles.splitGrid}>

        {/* Left Column (Prose & Tables) */}
        <div className={styles.splitLeft}>

          <div id="auth" ref={authRef} style={{ marginBottom: '80px', scrollMarginTop: '100px' }}>
            <h2 style={{ marginTop: 0, fontSize: '1.8rem', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '24px', borderBottom: '1px solid var(--docs-border-strong)', paddingBottom: '12px' }}>
              {isZh ? '1. 鉴权与安全' : '1. Authentication & Security'}
            </h2>
            <p style={{ color: 'var(--text-primary)', lineHeight: 1.7, marginBottom: '16px' }}>
              {isZh
                ? '控制面使用开发者 API 密钥进行 API 鉴权；网关则使用独立的短期实验 JWT 校验代理请求：'
                : 'The control plane uses a Developer API Key for API access. The Gateway uses a separate, short-lived experiment JWT for requests:'}
            </p>
            <ul style={{ color: 'var(--text-secondary)', paddingLeft: '20px', lineHeight: 1.8, fontSize: '0.95rem', margin: 0 }}>
              {isZh ? (
                <>
                  <li><strong>控制面（令牌签发与 M2M API）</strong>：通过 <code style={codeStyle}>Authorization: Bearer pd_live_...</code> 携带持久开发者 API 密钥（<code style={codeStyle}>pd_live_...</code>）完成鉴权。</li>
                  <li><strong>数据面（边缘网关入口）</strong>：通过 <code style={codeStyle}>X-Chaos-Token: &lt;jwt&gt;</code>（推荐）或 <code style={codeStyle}>Authorization: Bearer &lt;jwt&gt;</code> 传递短期混沌实验 JWT。网关会校验签名、有效期与撤销状态，并在转发前清除实验凭据。</li>
                  <li><strong>网关 CORS 策略（无凭据模式）</strong>：网关会在 <code style={codeStyle}>Access-Control-Allow-Origin</code> 中回显请求 <code style={codeStyle}>Origin</code>，且不返回 <code style={codeStyle}>Access-Control-Allow-Credentials</code>。浏览器客户端请直接使用实验 JWT 进行网关鉴权。</li>
                  <li><strong>账户配额与并发上限</strong>：每账号最多持有 <strong>5 个并发活跃令牌</strong>，并共享 <strong>每小时 30 次 / 每日 100 次</strong>（UTC 窗口）的账户调用配额，覆盖 Web/REST/MCP 令牌签发、Dashboard RUN 探测、AI What-if 与 AI AutoFill。</li>
                </>
              ) : (
                <>
                  <li><strong>Control Plane (Token Minting &amp; M2M API)</strong>: Authenticate with your persistent Developer API Key (<code style={codeStyle}>pd_live_...</code>) via <code style={codeStyle}>Authorization: Bearer pd_live_...</code>.</li>
                  <li><strong>Data Plane (Edge Gateway Ingress)</strong>: Pass the ephemeral chaos JWT via <code style={codeStyle}>X-Chaos-Token: &lt;jwt&gt;</code> (recommended) or <code style={codeStyle}>Authorization: Bearer &lt;jwt&gt;</code>. The Gateway verifies the token signature, expiry, and revocation state and removes experiment credentials before forwarding.</li>
                  <li><strong>Gateway CORS Policy (Non-Credentialed)</strong>: The Gateway reflects the request <code style={codeStyle}>Origin</code> in <code style={codeStyle}>Access-Control-Allow-Origin</code> and omits <code style={codeStyle}>Access-Control-Allow-Credentials</code>. Browser clients authenticate Gateway requests with the experiment JWT.</li>
                  <li><strong>Account Quotas &amp; Concurrency</strong>: Each account can hold up to <strong>5 concurrent active tokens</strong> and shares an invocation quota of <strong>30/hour and 100/day</strong> (UTC windows) across Web/REST/MCP token minting, Dashboard RUN probes, AI What-if, and AI AutoFill.</li>
                </>
              )}
            </ul>
          </div>

          <div id="injection" ref={injectionRef} style={{ minHeight: '800px', scrollMarginTop: '100px' }}>
            <h2 style={{ marginTop: 0, fontSize: '1.8rem', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '24px', borderBottom: '1px solid var(--docs-border-strong)', paddingBottom: '12px' }}>
              {isZh ? '2. 代理数据面集成' : '2. Proxy Data Plane Integration'}
            </h2>
            <p style={{ color: 'var(--text-primary)', lineHeight: 1.7, marginBottom: '24px' }}>
              {isZh ? '签发短期边缘令牌以启动一次混沌代理实验会话。' : 'Create an ephemeral edge token to initiate a chaos proxy session.'}
            </p>

            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '40px' }}>
              <span style={{ background: '#166534', color: '#4ade80', padding: '4px 8px', borderRadius: '4px', fontSize: '0.8rem', fontWeight: 700, letterSpacing: '1px' }}>POST</span>
              <code style={{ fontFamily: 'var(--font-mono), monospace', color: 'var(--text-primary)', fontSize: '1.1rem' }}>/api/v1/chaos/tokens</code>
            </div>

            <h3 style={{ fontSize: '1.2rem', color: 'var(--text-primary)', marginBottom: '16px' }}>
              {isZh ? '请求体结构（Request Body Schema）' : 'Request Body Schema'}
            </h3>
            <div className={styles.tableScrollWrap}>
            <table className={styles.docsTable}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--docs-border-strong)', color: 'var(--text-secondary)' }}>
                  <th style={{ padding: '12px 0', fontWeight: 500 }}>{isZh ? '字段' : 'Field'}</th>
                  <th style={{ padding: '12px 0', fontWeight: 500 }}>{isZh ? '类型' : 'Type'}</th>
                  <th style={{ padding: '12px 0', fontWeight: 500 }}>{isZh ? '属性' : 'Attributes'}</th>
                  <th style={{ padding: '12px 0', fontWeight: 500 }}>{isZh ? '说明' : 'Description'}</th>
                </tr>
              </thead>
              <tbody>
                <tr style={{ borderBottom: '1px solid var(--docs-border)' }}>
                  <td style={{ padding: '16px 0' }}><code style={codeStyle}>targetHost</code></td>
                  <td style={{ padding: '16px 0', color: 'var(--docs-type-color)' }}>string</td>
                  <td style={{ padding: '16px 0', color: 'var(--docs-danger)', fontSize: '0.8rem' }}>{isZh ? '必填' : 'required'}</td>
                  <td style={{ padding: '16px 0', color: 'var(--text-primary)', lineHeight: 1.5 }}>
                    {isZh ? '经授权的上游主机名或公网 IP 地址，可选附加端口。' : 'The authorized upstream hostname or public IP address, with an optional port.'}
                  </td>
                </tr>
                <tr style={{ borderBottom: '1px solid var(--docs-border)' }}>
                  <td style={{ padding: '16px 0' }}><code style={codeStyle}>fault</code></td>
                  <td style={{ padding: '16px 0', color: 'var(--docs-type-color)' }}>string</td>
                  <td style={{ padding: '16px 0', color: 'var(--docs-danger)', fontSize: '0.8rem' }}>{isZh ? '必填' : 'required'}</td>
                  <td style={{ padding: '16px 0', color: 'var(--text-primary)', lineHeight: 1.5 }}>
                    {isZh ? (
                      <>
                        故障模式：<code style={codeStyle}>502</code> Bad Gateway、<code style={codeStyle}>504</code> Gateway Timeout、<code style={codeStyle}>429</code> Rate Limit、<code style={codeStyle}>444</code>（对符合条件的请求确定性返回空正文 HTTP 444），或 <code style={codeStyle}>latency</code>（流量降级模式，支持可选概率丢包与响应变异）。
                      </>
                    ) : (
                      <>
                        Fault pattern: <code style={codeStyle}>502</code> Bad Gateway, <code style={codeStyle}>504</code> Gateway Timeout, <code style={codeStyle}>429</code> Rate Limit, <code style={codeStyle}>444</code> (deterministic empty HTTP 444 for eligible requests), or <code style={codeStyle}>latency</code> (Traffic Degradation with optional probabilistic loss).
                      </>
                    )}
                  </td>
                </tr>
                <tr style={{ borderBottom: '1px solid var(--docs-border)' }}>
                  <td style={{ padding: '16px 0' }}><code style={codeStyle}>scope</code></td>
                  <td style={{ padding: '16px 0', color: 'var(--docs-type-color)' }}>string</td>
                  <td style={{ padding: '16px 0', color: 'var(--text-secondary)', fontSize: '0.8rem' }}>{isZh ? '可选' : 'optional'}</td>
                  <td style={{ padding: '16px 0', color: 'var(--text-primary)', lineHeight: 1.5 }}>
                    {isZh
                      ? 'Global（默认）、Cloud ASNs、Cellular、Cross-Region 或 Bots Only。未命中配置范围的请求在通过鉴权后可不注入指定故障直接放行转发。'
                      : 'Global (default), Cloud ASNs, Cellular, Cross-Region, or Bots Only. A request outside the configured scope can be forwarded without the selected fault after authorization.'}
                  </td>
                </tr>
                <tr style={{ borderBottom: '1px solid var(--docs-border)' }}>
                  <td style={{ padding: '16px 0' }}><code style={codeStyle}>latency</code></td>
                  <td style={{ padding: '16px 0', color: 'var(--docs-type-color)' }}>number</td>
                  <td style={{ padding: '16px 0', color: 'var(--text-secondary)', fontSize: '0.8rem' }}>{isZh ? '可选' : 'optional'}</td>
                  <td style={{ padding: '16px 0', color: 'var(--text-primary)', lineHeight: 1.5 }}>
                    {isZh ? 'latency 模式下的基础延迟（毫秒），范围 0–10,000，默认 0。' : 'Base delay in milliseconds for latency mode, from 0 to 10,000. Default: 0.'}
                  </td>
                </tr>
                <tr style={{ borderBottom: '1px solid var(--docs-border)' }}>
                  <td style={{ padding: '16px 0' }}><code style={codeStyle}>jitter</code></td>
                  <td style={{ padding: '16px 0', color: 'var(--docs-type-color)' }}>number</td>
                  <td style={{ padding: '16px 0', color: 'var(--text-secondary)', fontSize: '0.8rem' }}>{isZh ? '可选' : 'optional'}</td>
                  <td style={{ padding: '16px 0', color: 'var(--text-primary)', lineHeight: 1.5 }}>
                    {isZh ? '网络抖动（毫秒），范围 0–10,000，默认 0。在 latency 模式下不可大于基础延迟。' : 'Jitter in milliseconds, from 0 to 10,000. Default: 0. In latency mode it cannot exceed the base delay.'}
                  </td>
                </tr>
                <tr style={{ borderBottom: '1px solid var(--docs-border)' }}>
                  <td style={{ padding: '16px 0' }}><code style={codeStyle}>packetLoss</code></td>
                  <td style={{ padding: '16px 0', color: 'var(--docs-type-color)' }}>number</td>
                  <td style={{ padding: '16px 0', color: 'var(--text-secondary)', fontSize: '0.8rem' }}>{isZh ? '可选' : 'optional'}</td>
                  <td style={{ padding: '16px 0', color: 'var(--text-primary)', lineHeight: 1.5 }}>
                    {isZh ? (
                      <>
                        在 <code style={codeStyle}>latency</code> 模式下，单个符合条件的 HTTP 请求触发模拟丢包的概率（0–100%）。0 表示关闭，100 表示必定触发，中间概率按次独立采样。命中时直接返回空正文 HTTP 444 且不转发至上游；未命中则继续执行配置的延迟、抖动、正常转发及响应处理。
                      </>
                    ) : (
                      <>
                        Simulated Packet Loss probability (0–100%) per eligible HTTP request in <code style={codeStyle}>latency</code> mode. 0 disables loss, 100 always triggers, and intermediate rates are sampled independently. A hit returns an empty HTTP 444 without forwarding upstream. A miss continues through configured latency, jitter, and normal forwarding and response handling.
                      </>
                    )}
                  </td>
                </tr>
                <tr style={{ borderBottom: '1px solid var(--docs-border)' }}>
                  <td style={{ padding: '16px 0' }}><code style={codeStyle}>distribution</code></td>
                  <td style={{ padding: '16px 0', color: 'var(--docs-type-color)' }}>string</td>
                  <td style={{ padding: '16px 0', color: 'var(--text-secondary)', fontSize: '0.8rem' }}>{isZh ? '可选' : 'optional'}</td>
                  <td style={{ padding: '16px 0', color: 'var(--text-primary)', lineHeight: 1.5 }}>
                    {isZh ? (
                      <>
                        统计分布模型：<code style={codeStyle}>Uniform</code>、<code style={codeStyle}>Normal</code> 或 <code style={codeStyle}>Spikes</code>。
                      </>
                    ) : (
                      <>
                        Statistical distribution: <code style={codeStyle}>Uniform</code>, <code style={codeStyle}>Normal</code> or <code style={codeStyle}>Spikes</code>.
                      </>
                    )}
                  </td>
                </tr>
                <tr style={{ borderBottom: '1px solid var(--docs-border)' }}>
                  <td style={{ padding: '16px 0' }}><code style={codeStyle}>mutilationStrategy</code></td>
                  <td style={{ padding: '16px 0', color: 'var(--docs-type-color)' }}>string</td>
                  <td style={{ padding: '16px 0', color: 'var(--text-secondary)', fontSize: '0.8rem' }}>{isZh ? '可选' : 'optional'}</td>
                  <td style={{ padding: '16px 0', color: 'var(--text-primary)', lineHeight: 1.5 }}>
                    {isZh ? (
                      <>
                        <code style={codeStyle}>latency</code> 模式下，当符合条件的请求进入上游响应处理阶段时的可选响应变异策略：<code style={codeStyle}>None</code>、<code style={codeStyle}>Unexpected EOF</code>、<code style={codeStyle}>Type Poisoning</code>、<code style={codeStyle}>Empty Shell</code>。
                      </>
                    ) : (
                      <>
                        Optional response mutation in latency mode when an eligible request reaches upstream response handling: <code style={codeStyle}>None</code>, <code style={codeStyle}>Unexpected EOF</code>, <code style={codeStyle}>Type Poisoning</code>, <code style={codeStyle}>Empty Shell</code>.
                      </>
                    )}
                  </td>
                </tr>
                <tr style={{ borderBottom: '1px solid var(--docs-border)' }}>
                  <td style={{ padding: '16px 0' }}><code style={codeStyle}>customTtl</code></td>
                  <td style={{ padding: '16px 0', color: 'var(--docs-type-color)' }}>number</td>
                  <td style={{ padding: '16px 0', color: 'var(--text-secondary)', fontSize: '0.8rem' }}>{isZh ? '可选' : 'optional'}</td>
                  <td style={{ padding: '16px 0', color: 'var(--text-primary)', lineHeight: 1.5 }}>
                    {isZh ? 'Agent API 令牌有效期（小时），范围 0.05–2，默认 0.25 小时（15 分钟）。' : 'Agent API token TTL in hours, from 0.05 to 2. Default: 0.25 hours (15 minutes).'}
                  </td>
                </tr>
              </tbody>
            </table>
            </div>
          </div>
        </div>

        {/* Right Column (Code Snippets) */}
        <div className={styles.splitRight}>
          <div className={styles.stickyCodeCard}>
            <div className={styles.stickyCodeHeader}>
              <div style={{ width: '12px', height: '12px', borderRadius: '50%', background: '#ff5f56' }} />
              <div style={{ width: '12px', height: '12px', borderRadius: '50%', background: '#ffbd2e' }} />
              <div style={{ width: '12px', height: '12px', borderRadius: '50%', background: '#27c93f' }} />
            </div>

            <div className={styles.stickyCodeBody}>
              {activeSection === 'auth' && (
                <div className={styles.codeFade}>
                  <span style={{ color: '#38bdf8' }}>X-Chaos-Token</span>: <span style={{ color: '#4ade80' }}>$PANIC_TOKEN</span>

                  <div style={{ color: '#6b7280', marginTop: '16px' }}>
                    {isZh ? '# 将此凭据随请求发送至 Panic Design 网关。' : '# Send this credential to the Panic Design Gateway.'}
                  </div>
                </div>
              )}

              {activeSection === 'injection' && (
                <div className={styles.codeFade}>
                  <div style={{ lineHeight: 1.6 }}>
                    <span style={{ color: '#a78bfa' }}>payload</span> = {'{'}<br/>
                    &nbsp;&nbsp;<span style={{ color: '#38bdf8' }}>&quot;targetHost&quot;</span>: <span style={{ color: '#a3e635' }}>&quot;api.yourbackend.com&quot;</span>,<br/>
                    &nbsp;&nbsp;<span style={{ color: '#38bdf8' }}>&quot;fault&quot;</span>: <span style={{ color: '#a3e635' }}>&quot;latency&quot;</span>,<br/>
                    &nbsp;&nbsp;<span style={{ color: '#38bdf8' }}>&quot;latency&quot;</span>: <span style={{ color: '#f59e0b' }}>500</span>,<br/>
                    &nbsp;&nbsp;<span style={{ color: '#38bdf8' }}>&quot;jitter&quot;</span>: <span style={{ color: '#f59e0b' }}>50</span>,<br/>
                    &nbsp;&nbsp;<span style={{ color: '#38bdf8' }}>&quot;packetLoss&quot;</span>: <span style={{ color: '#f59e0b' }}>5</span>,<br/>
                    &nbsp;&nbsp;<span style={{ color: '#38bdf8' }}>&quot;distribution&quot;</span>: <span style={{ color: '#a3e635' }}>&quot;Normal&quot;</span>,<br/>
                    &nbsp;&nbsp;<span style={{ color: '#38bdf8' }}>&quot;mutilationStrategy&quot;</span>: <span style={{ color: '#a3e635' }}>&quot;Type Poisoning&quot;</span><br/>
                    {'}'}<br/>
                    <span style={{ color: '#f472b6' }}>import</span> os<br/>
                    <span style={{ color: '#f472b6' }}>import</span> requests<br/>
                    <span style={{ color: '#a78bfa' }}>headers</span> = {'{"Authorization": "Bearer " + os.environ["PANIC_DESIGN_API_KEY"]}'}<br/>
                    <br/>
                    <span style={{ color: '#a78bfa' }}>response</span> = requests.post(<br/>
                    &nbsp;&nbsp;<span style={{ color: '#a3e635' }}>&quot;https://panic.andrewwangdev.com/api/v1/chaos/tokens&quot;</span>,<br/>
                    &nbsp;&nbsp;json=payload,<br/>
                    &nbsp;&nbsp;headers=headers<br/>
                    )<br/><br/>
                    response.raise_for_status()<br/>
                    result = response.json()<br/>
                    <span style={{ color: '#6b7280' }}>
                      {isZh ? '# 仅将 result["jwtToken"] 保密用于网关请求。' : '# Keep result["jwtToken"] private for the Gateway request.'}
                    </span><br/>
                    <span style={{ color: '#a78bfa' }}>print</span>(result[&quot;tokenId&quot;], result[&quot;expiresAt&quot;])
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 3. Full-width Section */}
      <div className={styles.sectionWrap}>

        {/* Edge Error Matrix */}
        <h2 style={{ fontSize: '1.8rem', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '32px' }}>
          {isZh ? '3. 边缘错误矩阵（Edge Error Matrix）' : '3. Edge Error Matrix'}
        </h2>
        <div className={`${styles.tableScrollWrap} ${styles.tableScrollMatrix}`}>
        <table className={styles.matrixTable}>
          <thead>
            <tr style={{ background: 'var(--docs-table-head-bg)', borderBottom: '1px solid var(--docs-border-strong)' }}>
              <th style={{ padding: '16px 24px', fontWeight: 500, color: 'var(--docs-muted-text)' }}>{isZh ? 'HTTP 状态码' : 'HTTP Status'}</th>
              <th style={{ padding: '16px 24px', fontWeight: 500, color: 'var(--docs-muted-text)' }}>{isZh ? '错误原因 / 错误码' : 'Error Reason / Code'}</th>
              <th style={{ padding: '16px 24px', fontWeight: 500, color: 'var(--docs-muted-text)' }}>{isZh ? '说明与排查建议' : 'Resolution'}</th>
            </tr>
          </thead>
          <tbody>
            <tr style={{ borderBottom: '1px solid var(--docs-border)' }}>
              <td style={{ padding: '20px 24px', color: 'var(--docs-danger)', fontWeight: 600 }}>400 Bad Request</td>
              <td style={{ padding: '20px 24px' }}>{isZh ? '纯文本' : 'Plain text'}</td>
              <td style={{ padding: '20px 24px', color: 'var(--docs-body-text)', lineHeight: 1.5 }}>
                {isZh ? '令牌缺少必需声明或格式非法，或目标地址未通过网关安全校验。' : 'The token has missing or malformed claims, or the destination failed the Gateway’s safety checks.'}
              </td>
            </tr>
            <tr style={{ borderBottom: '1px solid var(--docs-border)' }}>
              <td style={{ padding: '20px 24px', color: 'var(--docs-danger)', fontWeight: 600 }}>401 Unauthorized</td>
              <td style={{ padding: '20px 24px' }}>{isZh ? '纯文本' : 'Plain text'}</td>
              <td style={{ padding: '20px 24px', color: 'var(--docs-body-text)', lineHeight: 1.5 }}>
                {isZh ? '实验令牌缺失、无效、已过期或已撤销，或找不到对应的令牌/账户记录。' : 'Missing, invalid, expired, or revoked experiment token, or no matching token or account record.'}
              </td>
            </tr>
            <tr style={{ borderBottom: '1px solid var(--docs-border)' }}>
              <td style={{ padding: '20px 24px', color: 'var(--docs-warning)', fontWeight: 600 }}>429 Too Many Requests</td>
              <td style={{ padding: '20px 24px' }}>
                {isZh ? (
                  <>网关生成的响应为 <code style={codeStyle}>rate_limit_exceeded</code></>
                ) : (
                  <><code style={codeStyle}>rate_limit_exceeded</code> for Gateway-generated responses</>
                )}
              </td>
              <td style={{ padding: '20px 24px', color: 'var(--docs-body-text)', lineHeight: 1.5 }}>
                {isZh
                  ? '可能是合成限流响应、触发网关单令牌请求速率限制，或上游直接返回的 429。请检查 JSON 策略字段或关联审计事件确认是否为主动注入。'
                  : 'A synthetic rate-limit response, the Gateway’s per-token request limit, or a 429 from the upstream. Check the JSON policy field or correlate with an audit event to identify an injection.'}
              </td>
            </tr>
            <tr style={{ borderBottom: '1px solid var(--docs-border)' }}>
              <td style={{ padding: '20px 24px', color: 'var(--docs-danger)', fontWeight: 600 }}>502 Bad Gateway</td>
              <td style={{ padding: '20px 24px' }}>
                {isZh ? (
                  <>网关生成的响应为 <code style={codeStyle}>bad_gateway</code></>
                ) : (
                  <><code style={codeStyle}>bad_gateway</code> for Gateway-generated responses</>
                )}
              </td>
              <td style={{ padding: '20px 24px', color: 'var(--docs-body-text)', lineHeight: 1.5 }}>
                {isZh ? '可能是合成 502 故障响应、上游连接失败，或上游透传返回的 502。' : 'A synthetic Bad Gateway response, an upstream fetch failure, or a 502 passed through from the upstream.'}
              </td>
            </tr>
            <tr style={{ borderBottom: '1px solid var(--docs-border)' }}>
              <td style={{ padding: '20px 24px', color: 'var(--docs-danger)', fontWeight: 600 }}>504 Gateway Timeout</td>
              <td style={{ padding: '20px 24px' }}>
                {isZh ? (
                  <>合成响应为 <code style={codeStyle}>gateway_timeout</code></>
                ) : (
                  <><code style={codeStyle}>gateway_timeout</code> for the synthetic response</>
                )}
              </td>
              <td style={{ padding: '20px 24px', color: 'var(--docs-body-text)', lineHeight: 1.5 }}>
                {isZh ? '合成 504 策略会等待约两秒后返回超时响应；也可能为上游直接透传的 504。' : 'The synthetic 504 policy waits about two seconds and returns a timeout response. An upstream 504 can also be passed through.'}
              </td>
            </tr>
            <tr style={{ borderBottom: '1px solid var(--docs-border)' }}>
              <td style={{ padding: '20px 24px', color: 'var(--docs-danger)', fontWeight: 600 }}>500 Internal Server Error</td>
              <td style={{ padding: '20px 24px' }}>{isZh ? '纯文本' : 'Plain text'}</td>
              <td style={{ padding: '20px 24px', color: 'var(--docs-body-text)', lineHeight: 1.5 }}>
                {isZh
                  ? '网关缺少签名密钥配置（Fail-Closed）或发生网关内部处理异常。此类内部异常不会记为 UPSTREAM_ERROR。'
                  : 'The Gateway failed closed because its signing key was not configured, or encountered an unexpected Gateway-internal processing error. Internal errors are never recorded as UPSTREAM_ERROR.'}
              </td>
            </tr>
            <tr style={{ borderBottom: '1px solid var(--docs-border)' }}>
              <td style={{ padding: '20px 24px', color: 'var(--docs-danger)', fontWeight: 600 }}>503 Service Unavailable</td>
              <td style={{ padding: '20px 24px' }}>{isZh ? '纯文本' : 'Plain text'}</td>
              <td style={{ padding: '20px 24px', color: 'var(--docs-body-text)', lineHeight: 1.5 }}>
                {isZh ? '网关无法校验令牌撤销状态且没有可用的缓存记录。' : 'The Gateway could not check revocation state and had no acceptable cached record.'}
              </td>
            </tr>
            <tr>
              <td style={{ padding: '20px 24px', color: 'var(--docs-danger)', fontWeight: 600 }}>HTTP 444</td>
              <td style={{ padding: '20px 24px' }}><code style={codeStyle}>Empty body</code></td>
              <td style={{ padding: '20px 24px', color: 'var(--docs-body-text)', lineHeight: 1.5 }}>
                {isZh ? (
                  <>
                    网关终止上游转发并主动返回 HTTP 444 作为可观测故障信号，同时附带 <code style={codeStyle}>X-Chaos-Executed-Fault</code> 响应头。写入审计日志时，对应事件包含 <code style={codeStyle}>statusCode=444</code>，直接模式下为 <code style={codeStyle}>injectedFault=444</code>，概率丢包命中时为 <code style={codeStyle}>injectedFault=DROP_444</code>。请结合 <code style={codeStyle}>X-Chaos-Executed-Fault</code> 与网关审计记录确认注入，仅凭超时或无响应不足以定性。
                  </>
                ) : (
                  <>
                    The gateway stops upstream forwarding and intentionally returns HTTP 444 as an observable fault signal with <code style={codeStyle}>X-Chaos-Executed-Fault</code>. When recorded, the corresponding audit event contains <code style={codeStyle}>statusCode=444</code> with <code style={codeStyle}>injectedFault=444</code> in direct mode or <code style={codeStyle}>injectedFault=DROP_444</code> for a probabilistic Packet Loss hit. Confirm injection by checking <code style={codeStyle}>X-Chaos-Executed-Fault</code> and matching the response to the gateway audit record. A timeout or missing response alone is inconclusive.
                  </>
                )}
              </td>
            </tr>
          </tbody>
        </table>
        </div>

        {/* 4. AI Agent & Codex Integration */}
        <div id="agent-integration" style={{ marginBottom: '80px', scrollMarginTop: '100px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '24px' }}>
            <Terminal size={28} color="var(--docs-accent)" />
            <h2 style={{ fontSize: '1.8rem', fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
              {isZh ? '4. AI 智能体与远程 MCP 集成' : '4. AI Agent & Remote MCP Integration'}
            </h2>
          </div>

          <p style={{ color: 'var(--text-secondary)', lineHeight: 1.7, fontSize: '1rem', marginBottom: '24px' }}>
            {isZh ? (
              <>
                AI 编程智能体（如 <strong>Cursor</strong>、<strong>Claude Code</strong>、<strong>Codex</strong> 或 <strong>Antigravity</strong>）既可以通过原生 <strong>Remote Streamable HTTP MCP 端点</strong>（<code style={codeStyle}>https://panic.andrewwangdev.com/api/mcp</code>）接入，也可以配合账号的开发者 API 密钥（<code style={codeStyle}>pd_live_...</code>）通过 M2M REST API + <code style={codeStyle}>SKILL.md</code> 集成。
              </>
            ) : (
              <>
                AI Coding Agents (such as <strong>Cursor</strong>, <strong>Claude Code</strong>, <strong>Codex</strong>, or <strong>Antigravity</strong>) can integrate either via the native <strong>Remote Streamable HTTP MCP endpoint</strong> (<code style={codeStyle}>https://panic.andrewwangdev.com/api/mcp</code>) or via M2M REST API + <code style={codeStyle}>SKILL.md</code> using your Account Developer API Key (<code style={codeStyle}>pd_live_...</code>).
              </>
            )}
          </p>

          <div style={{ background: 'var(--docs-card-bg)', border: '1px solid var(--docs-border)', borderRadius: '12px', padding: '24px', marginBottom: '24px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px', color: 'var(--docs-accent)', fontWeight: 600, fontSize: '0.95rem' }}>
              <Code2 size={18} />
              <span>{isZh ? '远程 MCP 服务（无状态 Streamable HTTP）' : 'Remote MCP Server (Stateless Streamable HTTP)'}</span>
            </div>
            <p style={{ color: 'var(--docs-body-text)', lineHeight: 1.7, fontSize: '0.9rem', margin: '0 0 12px 0' }}>
              {isZh ? (
                <>
                  端点：<code style={codeStyle}>POST https://panic.andrewwangdev.com/api/mcp</code>，需携带请求头 <code style={codeStyle}>Authorization: Bearer $PANIC_DESIGN_API_KEY</code> 与 <code style={codeStyle}>Accept: application/json, text/event-stream</code>（适用于支持鉴权 Streamable HTTP 的客户端）。
                </>
              ) : (
                <>
                  Endpoint: <code style={codeStyle}>POST https://panic.andrewwangdev.com/api/mcp</code> with headers <code style={codeStyle}>Authorization: Bearer $PANIC_DESIGN_API_KEY</code> and <code style={codeStyle}>Accept: application/json, text/event-stream</code> for clients that support authenticated Streamable HTTP.
                </>
              )}
            </p>
            <ul style={{ color: 'var(--docs-muted-text)', paddingLeft: '20px', lineHeight: 1.8, fontSize: '0.9rem', margin: 0 }}>
              <li><strong>{isZh ? '工具（Tools）' : 'Tools'}</strong>: <code style={codeStyle}>panic_mint_chaos_token</code>, <code style={codeStyle}>panic_list_chaos_tokens</code>, <code style={codeStyle}>panic_revoke_chaos_token</code>, <code style={codeStyle}>panic_revoke_all_chaos_tokens</code>, <code style={codeStyle}>panic_get_quota_status</code>, <code style={codeStyle}>panic_query_audit_logs</code>.</li>
              <li><strong>{isZh ? '资源（Resources）' : 'Resources'}</strong>: <code style={codeStyle}>panic://specs/fault-matrix</code>, <code style={codeStyle}>panic://tokens/active</code>.</li>
              <li><strong>{isZh ? '提示词（Prompt）' : 'Prompt'}</strong>: <code style={codeStyle}>chaos_resilience_experiment</code>.</li>
              <li>
                <strong>{isZh ? 'REST 对等能力' : 'REST Parity'}</strong>:{' '}
                {isZh ? (
                  <><code style={codeStyle}>GET /api/user/stats</code> 与 <code style={codeStyle}>POST /api/user/revoke-all</code> 同样支持 <code style={codeStyle}>Authorization: Bearer $PANIC_DESIGN_API_KEY</code>。</>
                ) : (
                  <><code style={codeStyle}>GET /api/user/stats</code> and <code style={codeStyle}>POST /api/user/revoke-all</code> also accept <code style={codeStyle}>Authorization: Bearer $PANIC_DESIGN_API_KEY</code>.</>
                )}
              </li>
            </ul>
          </div>

          <div style={{ background: 'var(--docs-card-bg)', border: '1px solid var(--docs-border)', borderRadius: '12px', padding: '24px', marginBottom: '32px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '16px', color: 'var(--docs-accent)', fontWeight: 600, fontSize: '0.95rem' }}>
              <ShieldCheck size={18} />
              <span>{isZh ? '智能体实验流程' : 'Agent experiment workflow'}</span>
            </div>
            <ol style={{ color: 'var(--docs-body-text)', paddingLeft: '20px', lineHeight: 1.8, fontSize: '0.9rem', margin: 0 }}>
              {isZh ? (
                <>
                  <li>在右上角账户菜单打开 <strong>管理 API 密钥 ➔ 生成密钥</strong> 获取开发者 API 密钥。</li>
                  <li>通过环境变量 <code style={codeStyle}>PANIC_DESIGN_API_KEY</code> 将密钥提供给 AI 智能体运行环境。</li>
                  <li>智能体调用 <code style={codeStyle}>POST /api/v1/chaos/tokens</code> 按目标故障参数签发混沌实验令牌。</li>
                  <li>智能体携带请求头 <code style={codeStyle}>X-Chaos-Token: &lt;jwt&gt;</code> 请求 <code style={codeStyle}>https://gateway.andrewwangdev.com</code> 以验证上游韧性。</li>
                  <li>已记录的审计事件可在 <strong style={{ color: 'var(--docs-accent)' }}>审计日志控制台</strong>（<code style={codeStyle}>/logs</code>）中查看。</li>
                </>
              ) : (
                <>
                  <li>Generate your Developer API Key in the user dropdown: <strong>Manage API Key ➔ Generate Key</strong>.</li>
                  <li>Provide the key to your AI agent environment via the <code style={codeStyle}>PANIC_DESIGN_API_KEY</code> variable.</li>
                  <li>The agent calls <code style={codeStyle}>POST /api/v1/chaos/tokens</code> to mint a chaos token with desired fault parameters.</li>
                  <li>The agent tests upstream resilience by calling <code style={codeStyle}>https://gateway.andrewwangdev.com</code> with header <code style={codeStyle}>X-Chaos-Token: &lt;jwt&gt;</code>.</li>
                  <li>Recorded audit events are available in the <strong style={{ color: 'var(--docs-accent)' }}>Audit Logs Console</strong> (<code style={codeStyle}>/logs</code>).</li>
                </>
              )}
            </ol>
          </div>

          <pre style={{
            background: '#0a0a0a',
            border: '1px solid var(--docs-border)',
            padding: '20px',
            borderRadius: '12px',
            fontFamily: 'var(--font-mono), monospace',
            fontSize: '0.85rem',
            color: '#d4d4d8',
            lineHeight: 1.6,
            overflowX: 'auto'
          }}>
{`# 1. Save the issued experiment JWT without printing the mint response (requires jq).
CHAOS_JWT=$(curl --silent --show-error --fail \\
  -X POST https://panic.andrewwangdev.com/api/v1/chaos/tokens \\
  -H "Authorization: Bearer $PANIC_DESIGN_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"targetHost": "api.example.com", "fault": "502", "customTtl": 0.25}' \\
  | jq -er '.jwtToken // error("Missing experiment token")') || exit 1

# 2. Send a request to a path on your authorized target through the Gateway.
curl -i -H "X-Chaos-Token: $CHAOS_JWT" \\
  "https://gateway.andrewwangdev.com/v1/checkout"`}
          </pre>
        </div>

        {/* 5. Audit Logs API */}
        <div style={{ marginBottom: '80px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '24px' }}>
            <Activity size={28} color="var(--docs-accent)" />
            <h2 style={{ fontSize: '1.8rem', fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
              {isZh ? '5. 审计日志 API（Audit Logs API）' : '5. Audit Logs API'}
            </h2>
          </div>

          <p style={{ color: 'var(--text-secondary)', lineHeight: 1.7, fontSize: '1rem', marginBottom: '24px' }}>
            {isZh
              ? '通过控制面查询已记录的审计事件。网关日志采用异步落库并按令牌限流，请预留写入时间，且不要仅凭单条日志尚未出现就下定论。'
              : 'Query recorded audit events via the control plane. Gateway writes are asynchronous and rate-limited per token. Allow time for a record to appear, and treat a missing record alone as inconclusive.'}
          </p>

          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '24px' }}>
            <span style={{ background: '#1e3a8a', color: '#dbeafe', padding: '4px 8px', borderRadius: '4px', fontSize: '0.8rem', fontWeight: 700, letterSpacing: '1px' }}>GET</span>
            <code style={{ fontFamily: 'var(--font-mono), monospace', color: 'var(--text-primary)', fontSize: '1.1rem' }}>/api/audit/logs</code>
          </div>

          <h3 style={{ fontSize: '1.2rem', color: 'var(--text-primary)', marginBottom: '16px' }}>
            {isZh ? '查询参数（Query Parameters）' : 'Query Parameters'}
          </h3>
          <div className={`${styles.tableScrollWrap} ${styles.tableScrollParams}`}>
          <table className={styles.docsTable}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--docs-border-strong)', color: 'var(--text-secondary)' }}>
                <th style={{ padding: '12px 0', fontWeight: 500 }}>{isZh ? '参数' : 'Parameter'}</th>
                <th style={{ padding: '12px 0', fontWeight: 500 }}>{isZh ? '类型' : 'Type'}</th>
                <th style={{ padding: '12px 0', fontWeight: 500 }}>{isZh ? '默认值' : 'Default'}</th>
                <th style={{ padding: '12px 0', fontWeight: 500 }}>{isZh ? '说明' : 'Description'}</th>
              </tr>
            </thead>
            <tbody>
              <tr style={{ borderBottom: '1px solid var(--docs-border)' }}>
                <td style={{ padding: '16px 0' }}><code style={codeStyle}>page</code></td>
                <td style={{ padding: '16px 0', color: 'var(--docs-type-color)' }}>integer</td>
                <td style={{ padding: '16px 0', color: 'var(--text-secondary)' }}>1</td>
                <td style={{ padding: '16px 0', color: 'var(--text-primary)', lineHeight: 1.5 }}>
                  {isZh ? '分页页码（从 1 开始的整数）。' : '1-indexed page number.'}
                </td>
              </tr>
              <tr style={{ borderBottom: '1px solid var(--docs-border)' }}>
                <td style={{ padding: '16px 0' }}><code style={codeStyle}>limit</code></td>
                <td style={{ padding: '16px 0', color: 'var(--docs-type-color)' }}>integer</td>
                <td style={{ padding: '16px 0', color: 'var(--text-secondary)' }}>25</td>
                <td style={{ padding: '16px 0', color: 'var(--text-primary)', lineHeight: 1.5 }}>
                  {isZh ? '返回的最大记录数（1–100）。' : 'Max records to return (1-100).'}
                </td>
              </tr>
              <tr style={{ borderBottom: '1px solid var(--docs-border)' }}>
                <td style={{ padding: '16px 0' }}><code style={codeStyle}>source</code></td>
                <td style={{ padding: '16px 0', color: 'var(--docs-type-color)' }}>string</td>
                <td style={{ padding: '16px 0', color: 'var(--text-secondary)' }}>ALL</td>
                <td style={{ padding: '16px 0', color: 'var(--text-primary)', lineHeight: 1.5 }}>
                  {isZh ? (
                    <>
                      按入口来源筛选：<code style={codeStyle}>WEB_DASHBOARD</code>、<code style={codeStyle}>AGENT_API</code>（REST/MCP 令牌产生的网关日志会继承该来源）或 <code style={codeStyle}>DIRECT_DATA_PLANE</code>（不带 source 声明的历史/直连令牌）。
                    </>
                  ) : (
                    <>
                      Filter by ingress origin: <code style={codeStyle}>WEB_DASHBOARD</code>, <code style={codeStyle}>AGENT_API</code> (inherited by gateway logs for REST/MCP tokens), or <code style={codeStyle}>DIRECT_DATA_PLANE</code> (legacy/direct tokens without source claim).
                    </>
                  )}
                </td>
              </tr>
              <tr style={{ borderBottom: '1px solid var(--docs-border)' }}>
                <td style={{ padding: '16px 0' }}><code style={codeStyle}>fault</code></td>
                <td style={{ padding: '16px 0', color: 'var(--docs-type-color)' }}>string</td>
                <td style={{ padding: '16px 0', color: 'var(--text-secondary)' }}>ALL</td>
                <td style={{ padding: '16px 0', color: 'var(--text-primary)', lineHeight: 1.5 }}>
                  {isZh ? (
                    <>
                      精确筛选时，<code style={codeStyle}>fault=DROP_444</code> 只匹配概率丢包命中，<code style={codeStyle}>fault=444</code> 只匹配直接 444 注入。<code style={codeStyle}>502</code>、<code style={codeStyle}>504</code> 和 <code style={codeStyle}>429</code> 也支持精确筛选。
                      {' '}<code style={codeStyle}>fault=latency</code> 按延迟策略结果分组，涵盖仅延迟（<code style={codeStyle}>latency</code>）、<code style={codeStyle}>DROP_444</code>、三种响应变异结果、<code style={codeStyle}>NO_FAULT_TRIGGERED</code> 和 <code style={codeStyle}>UPSTREAM_ERROR</code>；<code style={codeStyle}>fault=PASSTHROUGH</code> 分组覆盖 <code style={codeStyle}>PASSTHROUGH</code> 与 <code style={codeStyle}>PASSTHROUGH_UPSTREAM_ERROR</code>。
                    </>
                  ) : (
                    <>
                      For exact matches, use <code style={codeStyle}>fault=DROP_444</code> for probabilistic loss hits or <code style={codeStyle}>fault=444</code> for direct 444 injections. <code style={codeStyle}>502</code>, <code style={codeStyle}>504</code>, and <code style={codeStyle}>429</code> also support exact matches.
                      {' '}Use <code style={codeStyle}>fault=latency</code> to group latency policy outcomes: delay only (<code style={codeStyle}>latency</code>), <code style={codeStyle}>DROP_444</code>, the three response mutation outcomes, <code style={codeStyle}>NO_FAULT_TRIGGERED</code>, and <code style={codeStyle}>UPSTREAM_ERROR</code>. Use <code style={codeStyle}>fault=PASSTHROUGH</code> to group <code style={codeStyle}>PASSTHROUGH</code> and <code style={codeStyle}>PASSTHROUGH_UPSTREAM_ERROR</code>.
                    </>
                  )}
                </td>
              </tr>
              <tr style={{ borderBottom: '1px solid var(--docs-border)' }}>
                <td style={{ padding: '16px 0' }}><code style={codeStyle}>target</code></td>
                <td style={{ padding: '16px 0', color: 'var(--docs-type-color)' }}>string</td>
                <td style={{ padding: '16px 0', color: 'var(--text-secondary)' }}>{isZh ? '可选' : 'optional'}</td>
                <td style={{ padding: '16px 0', color: 'var(--text-primary)', lineHeight: 1.5 }}>
                  {isZh ? '不区分大小写的目标主机子串匹配。' : 'Case-insensitive target host substring search.'}
                </td>
              </tr>
            </tbody>
          </table>
          </div>

          <pre style={{
            background: '#0a0a0a',
            border: '1px solid var(--docs-border)',
            padding: '20px',
            borderRadius: '12px',
            fontFamily: 'var(--font-mono), monospace',
            fontSize: '0.85rem',
            color: '#d4d4d8',
            lineHeight: 1.6,
            overflowX: 'auto'
          }}>
{`# ${isZh ? '仅查询概率丢包命中' : 'Find probabilistic loss hits only'}
curl -s "https://panic.andrewwangdev.com/api/audit/logs?fault=DROP_444&limit=10" \\
  -H "Authorization: Bearer $PANIC_DESIGN_API_KEY"

# ${isZh ? '查询整组延迟策略结果' : 'Find all latency policy outcomes'}
curl -s "https://panic.andrewwangdev.com/api/audit/logs?fault=latency&limit=10" \\
  -H "Authorization: Bearer $PANIC_DESIGN_API_KEY"`}
          </pre>
        </div>

        {/* Appendix */}
        <div className={styles.appendixCard}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px', marginBottom: '32px' }}>
            <Microscope size={32} color="var(--text-primary)" />
            <h2 style={{ fontSize: '1.8rem', fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
              {isZh ? '附录：LGPA 路径建模引擎' : 'Appendix: LGPA Engine'}
            </h2>
          </div>

          <p style={{ color: 'var(--docs-muted-text)', marginBottom: '40px', lineHeight: 1.7, fontSize: '1.05rem' }}>
            {isZh ? (
              <>
                <strong style={{ color: 'var(--text-primary)' }}>延迟引导邻近仲裁（LGPA）</strong> 结合入口 PoP 坐标、目标 IP 地理位置以及 15 节点模拟拓扑来建模延迟感知网络路径。RUN 视图会将实测网关遥测与该模型并排呈现，AI 假设推演（AI What-if）则用于探索假设场景的变化。
              </>
            ) : (
              <>
                <strong style={{ color: 'var(--text-primary)' }}>Latency-Guided Proximity Arbitration (LGPA)</strong> models latency-aware network paths using ingress PoP geometry, target-IP coordinates, and a 15-node simulation topology. RUN shows measured Gateway telemetry alongside this model. AI What-if explores hypothetical changes.
              </>
            )}
          </p>

          <div style={{ display: 'grid', gap: '24px' }}>
            {lgpaPhases.map((phase, i) => (
              <div key={i} style={{ display: 'flex', gap: '16px', alignItems: 'flex-start' }}>
                <CheckCircle2 size={24} color="var(--docs-accent)" style={{ marginTop: '2px', flexShrink: 0 }} />
                <div>
                  <div style={{ color: 'var(--text-primary)', fontWeight: 600, marginBottom: '6px', fontSize: '1.1rem' }}>{phase.title}</div>
                  <div style={{ color: 'var(--docs-muted-text)', fontSize: '0.95rem', lineHeight: 1.5 }}>{phase.desc}</div>
                </div>
              </div>
            ))}
          </div>
        </div>

      </div>
    </div>
  );
}

const codeStyle = {
  fontFamily: 'var(--font-mono), monospace',
  fontSize: '0.85rem',
  background: 'var(--docs-code-bg)',
  padding: '4px 8px',
  borderRadius: '4px',
  color: 'var(--docs-code-color)'
};
