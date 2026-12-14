"use client";

import React, { useEffect, useRef, useState } from 'react';
import { Microscope, CheckCircle2, Terminal, Code2, ShieldCheck, Activity, ArrowRight, Globe, Route, Server } from 'lucide-react';
import styles from './docs.module.css';

const topologyNodes = [
  { id: 'W1', icon: Globe, title: 'Edge ingress', detail: 'Client requests enter the Panic Design Gateway.' },
  { id: 'W2', icon: Route, title: 'Proxy stage', detail: 'LGPA models the location of this hop.' },
  { id: 'W3', icon: Server, title: 'Target host', detail: 'Your backend receives forwarded requests.' },
];

export default function Docs() {
  const [activeSection, setActiveSection] = useState('auth');
  
  const authRef = useRef<HTMLDivElement>(null);
  const injectionRef = useRef<HTMLDivElement>(null);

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
    <div style={{ backgroundColor: 'var(--bg)', color: 'var(--text-primary)', fontFamily: 'Inter, sans-serif', minHeight: '100vh', paddingBottom: '120px' }}>
      
      {/* 1. Global Hero Section (Aligned with Dashboard) */}
      <div className={styles.hero}>
        <h1 style={{ fontSize: '3rem', fontWeight: 800, color: 'var(--text-primary)', letterSpacing: '-1px', margin: '0 0 12px 0' }}>API Documentation</h1>
        <p style={{ color: 'var(--text-secondary)', fontSize: '1.1rem', margin: '0 0 40px 0', maxWidth: '600px' }}>
          Integrating panic.design requires zero code changes.
        </p>
        
        <figure className={styles.topology} aria-labelledby="experiment-topology">
          <figcaption id="experiment-topology" className={styles.topologyCaption}>Experiment topology</figcaption>
          <ol className={styles.topologyTrack}>
            {topologyNodes.map(({ id, icon: Icon, title, detail }, index) => (
              <li key={id} className={styles.topologyNode} data-node={id}>
                <div className={styles.nodeHeader}>
                  <span className={styles.nodeIcon} aria-hidden="true"><Icon size={20} strokeWidth={1.65} /></span>
                  <span className={styles.nodeId}>{id}</span>
                </div>
                <div className={styles.nodeTitle}>{title}</div>
                <p className={styles.nodeDetail}>{detail}</p>
                {index < topologyNodes.length - 1 && (
                  <span className={styles.connector} aria-hidden="true"><ArrowRight size={14} /></span>
                )}
              </li>
            ))}
          </ol>
        </figure>
      </div>

      {/* 2. Split-Pane Layout */}
      <div style={{ maxWidth: '1200px', margin: '0 auto', padding: '0 40px', display: 'grid', gridTemplateColumns: '7fr 5fr', gap: '64px', position: 'relative' }}>
        
        {/* Left Column (Prose & Tables) */}
        <div style={{ paddingBottom: '120px', minWidth: 0 }}>
          
          <div id="auth" ref={authRef} style={{ marginBottom: '80px', scrollMarginTop: '100px' }}>
            <h2 style={{ marginTop: 0, fontSize: '1.8rem', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '24px', borderBottom: '1px solid #333', paddingBottom: '12px' }}>1. Authentication & Security</h2>
            <p style={{ color: 'var(--text-primary)', lineHeight: 1.7, marginBottom: '16px' }}>
              The control plane uses a Developer API Key for API access. The Gateway uses a separate, short-lived experiment JWT for requests:
            </p>
            <ul style={{ color: 'var(--text-secondary)', paddingLeft: '20px', lineHeight: 1.8, fontSize: '0.95rem', margin: 0 }}>
              <li><strong>Control Plane (Token Minting & M2M API)</strong>: Authenticate with your persistent Developer API Key (<code style={codeStyle}>pd_live_...</code>) via <code style={codeStyle}>Authorization: Bearer pd_live_...</code>.</li>
              <li><strong>Data Plane (Edge Gateway Ingress)</strong>: Pass the ephemeral chaos JWT via <code style={codeStyle}>X-Chaos-Token: &lt;jwt&gt;</code> (recommended) or <code style={codeStyle}>Authorization: Bearer &lt;jwt&gt;</code>. The Gateway verifies the token signature, expiry, and revocation state and removes experiment credentials before forwarding.</li>
              <li><strong>Gateway CORS Policy (Non-Credentialed)</strong>: The Gateway reflects the request <code style={codeStyle}>Origin</code> in <code style={codeStyle}>Access-Control-Allow-Origin</code> and omits <code style={codeStyle}>Access-Control-Allow-Credentials</code>. Browser clients authenticate Gateway requests with the experiment JWT.</li>
            </ul>
          </div>

          <div id="injection" ref={injectionRef} style={{ minHeight: '800px', scrollMarginTop: '100px' }}>
            <h2 style={{ marginTop: 0, fontSize: '1.8rem', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '24px', borderBottom: '1px solid #333', paddingBottom: '12px' }}>2. Proxy Data Plane Integration</h2>
            <p style={{ color: 'var(--text-primary)', lineHeight: 1.7, marginBottom: '24px' }}>
              Create an ephemeral edge token to initiate a chaos proxy session.
            </p>
            
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '40px' }}>
              <span style={{ background: '#166534', color: '#4ade80', padding: '4px 8px', borderRadius: '4px', fontSize: '0.8rem', fontWeight: 700, letterSpacing: '1px' }}>POST</span>
              <code style={{ fontFamily: 'var(--font-mono), monospace', color: 'var(--text-primary)', fontSize: '1.1rem' }}>/api/v1/chaos/tokens</code>
            </div>

            <h3 style={{ fontSize: '1.2rem', color: 'var(--text-primary)', marginBottom: '16px' }}>Request Body Schema</h3>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.9rem' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid #333', color: 'var(--text-secondary)' }}>
                  <th style={{ padding: '12px 0', fontWeight: 500 }}>Field</th>
                  <th style={{ padding: '12px 0', fontWeight: 500 }}>Type</th>
                  <th style={{ padding: '12px 0', fontWeight: 500 }}>Attributes</th>
                  <th style={{ padding: '12px 0', fontWeight: 500 }}>Description</th>
                </tr>
              </thead>
              <tbody>
                <tr style={{ borderBottom: '1px solid #222' }}>
                  <td style={{ padding: '16px 0' }}><code style={codeStyle}>targetHost</code></td>
                  <td style={{ padding: '16px 0', color: '#60a5fa' }}>string</td>
                  <td style={{ padding: '16px 0', color: '#ef4444', fontSize: '0.8rem' }}>required</td>
                  <td style={{ padding: '16px 0', color: 'var(--text-primary)', lineHeight: 1.5 }}>The authorized upstream hostname or public IP address, with an optional port.</td>
                </tr>
                <tr style={{ borderBottom: '1px solid #222' }}>
                  <td style={{ padding: '16px 0' }}><code style={codeStyle}>fault</code></td>
                  <td style={{ padding: '16px 0', color: '#60a5fa' }}>string</td>
                  <td style={{ padding: '16px 0', color: '#ef4444', fontSize: '0.8rem' }}>required</td>
                  <td style={{ padding: '16px 0', color: 'var(--text-primary)', lineHeight: 1.5 }}>
                    Fault pattern: <code style={codeStyle}>502</code> Bad Gateway, <code style={codeStyle}>504</code> Gateway Timeout, <code style={codeStyle}>429</code> Rate Limit, <code style={codeStyle}>444</code> (deterministic empty HTTP 444 for eligible requests), or <code style={codeStyle}>latency</code> (Traffic Degradation with optional probabilistic loss).
                  </td>
                </tr>
                <tr style={{ borderBottom: '1px solid #222' }}>
                  <td style={{ padding: '16px 0' }}><code style={codeStyle}>scope</code></td>
                  <td style={{ padding: '16px 0', color: '#60a5fa' }}>string</td>
                  <td style={{ padding: '16px 0', color: 'var(--text-secondary)', fontSize: '0.8rem' }}>optional</td>
                  <td style={{ padding: '16px 0', color: 'var(--text-primary)', lineHeight: 1.5 }}>Global (default), Cloud ASNs, Cellular, Cross-Region, or Bots Only. A request outside the configured scope can be forwarded without the selected fault after authorization.</td>
                </tr>
                <tr style={{ borderBottom: '1px solid #222' }}>
                  <td style={{ padding: '16px 0' }}><code style={codeStyle}>latency</code></td>
                  <td style={{ padding: '16px 0', color: '#60a5fa' }}>number</td>
                  <td style={{ padding: '16px 0', color: 'var(--text-secondary)', fontSize: '0.8rem' }}>optional</td>
                  <td style={{ padding: '16px 0', color: 'var(--text-primary)', lineHeight: 1.5 }}>Base delay in milliseconds for latency mode, from 0 to 10,000. Default: 0.</td>
                </tr>
                <tr style={{ borderBottom: '1px solid #222' }}>
                  <td style={{ padding: '16px 0' }}><code style={codeStyle}>jitter</code></td>
                  <td style={{ padding: '16px 0', color: '#60a5fa' }}>number</td>
                  <td style={{ padding: '16px 0', color: 'var(--text-secondary)', fontSize: '0.8rem' }}>optional</td>
                  <td style={{ padding: '16px 0', color: 'var(--text-primary)', lineHeight: 1.5 }}>Jitter in milliseconds, from 0 to 10,000. Default: 0. In latency mode it cannot exceed the base delay.</td>
                </tr>
                <tr style={{ borderBottom: '1px solid #222' }}>
                  <td style={{ padding: '16px 0' }}><code style={codeStyle}>packetLoss</code></td>
                  <td style={{ padding: '16px 0', color: '#60a5fa' }}>number</td>
                  <td style={{ padding: '16px 0', color: 'var(--text-secondary)', fontSize: '0.8rem' }}>optional</td>
                  <td style={{ padding: '16px 0', color: 'var(--text-primary)', lineHeight: 1.5 }}>Simulated Packet Loss probability (0–100%) per eligible HTTP request in <code style={codeStyle}>latency</code> mode. 0 disables loss, 100 always triggers, and intermediate rates are sampled independently. A hit returns an empty HTTP 444 without forwarding upstream. A miss continues through configured latency, jitter, and normal forwarding and response handling.</td>
                </tr>
                <tr style={{ borderBottom: '1px solid #222' }}>
                  <td style={{ padding: '16px 0' }}><code style={codeStyle}>distribution</code></td>
                  <td style={{ padding: '16px 0', color: '#60a5fa' }}>string</td>
                  <td style={{ padding: '16px 0', color: 'var(--text-secondary)', fontSize: '0.8rem' }}>optional</td>
                  <td style={{ padding: '16px 0', color: 'var(--text-primary)', lineHeight: 1.5 }}>Statistical distribution: <code style={codeStyle}>Uniform</code>, <code style={codeStyle}>Normal</code> or <code style={codeStyle}>Spikes</code>.</td>
                </tr>
                <tr style={{ borderBottom: '1px solid #222' }}>
                  <td style={{ padding: '16px 0' }}><code style={codeStyle}>mutilationStrategy</code></td>
                  <td style={{ padding: '16px 0', color: '#60a5fa' }}>string</td>
                  <td style={{ padding: '16px 0', color: 'var(--text-secondary)', fontSize: '0.8rem' }}>optional</td>
                  <td style={{ padding: '16px 0', color: 'var(--text-primary)', lineHeight: 1.5 }}>Optional response mutation in latency mode when an eligible request reaches upstream response handling: <code style={codeStyle}>None</code>, <code style={codeStyle}>Unexpected EOF</code>, <code style={codeStyle}>Type Poisoning</code>, <code style={codeStyle}>Empty Shell</code>.</td>
                </tr>
                <tr style={{ borderBottom: '1px solid #222' }}>
                  <td style={{ padding: '16px 0' }}><code style={codeStyle}>customTtl</code></td>
                  <td style={{ padding: '16px 0', color: '#60a5fa' }}>number</td>
                  <td style={{ padding: '16px 0', color: 'var(--text-secondary)', fontSize: '0.8rem' }}>optional</td>
                  <td style={{ padding: '16px 0', color: 'var(--text-primary)', lineHeight: 1.5 }}>Agent API token TTL in hours, from 0.05 to 2. Default: 0.25 hours (15 minutes).</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* Right Column (Code Snippets) */}
        <div style={{ position: 'relative', minWidth: 0 }}>
          <div style={{ 
            position: 'sticky', 
            top: '100px', 
            background: '#000000', 
            borderRadius: '16px', 
            border: '1px solid rgba(255,255,255,0.08)', 
            boxShadow: '0 0 30px rgba(0,255,204,0.03)',
            overflow: 'hidden'
          }}>
            <div style={{ background: '#111', padding: '12px 20px', borderBottom: '1px solid #222', display: 'flex', gap: '8px' }}>
              <div style={{ width: '12px', height: '12px', borderRadius: '50%', background: '#ff5f56' }} />
              <div style={{ width: '12px', height: '12px', borderRadius: '50%', background: '#ffbd2e' }} />
              <div style={{ width: '12px', height: '12px', borderRadius: '50%', background: '#27c93f' }} />
            </div>
            
            <div style={{ padding: '24px', fontFamily: 'var(--font-mono), monospace', fontSize: '0.85rem', color: '#d4d4d8', minHeight: '340px' }}>
              {activeSection === 'auth' && (
                <div style={{ animation: 'fadeIn 0.3s ease-out' }}>
                  <span style={{ color: '#38bdf8' }}>X-Chaos-Token</span>: <span style={{ color: '#4ade80' }}>$PANIC_TOKEN</span>
                  
                  <div style={{ color: '#6b7280', marginTop: '16px' }}># Send this credential to the Panic Design Gateway.</div>
                </div>
              )}

              {activeSection === 'injection' && (
                <div style={{ animation: 'fadeIn 0.3s ease-out' }}>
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
                    <span style={{ color: '#6b7280' }}># Keep result[&quot;jwtToken&quot;] private for the Gateway request.</span><br/>
                    <span style={{ color: '#a78bfa' }}>print</span>(result[&quot;tokenId&quot;], result[&quot;expiresAt&quot;])
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 3. Full-width Section */}
      <div style={{ maxWidth: '1200px', margin: '0 auto', padding: '0 40px' }}>
        
        {/* Edge Error Matrix */}
        <h2 style={{ fontSize: '1.8rem', fontWeight: 700, color: '#fff', marginBottom: '32px' }}>3. Edge Error Matrix</h2>
        <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.95rem', marginBottom: '80px', border: '1px solid #222' }}>
          <thead>
            <tr style={{ background: '#111', borderBottom: '1px solid #333' }}>
              <th style={{ padding: '16px 24px', fontWeight: 500, color: '#a1a1aa' }}>HTTP Status</th>
              <th style={{ padding: '16px 24px', fontWeight: 500, color: '#a1a1aa' }}>Error Reason / Code</th>
              <th style={{ padding: '16px 24px', fontWeight: 500, color: '#a1a1aa' }}>Resolution</th>
            </tr>
          </thead>
          <tbody>
            <tr style={{ borderBottom: '1px solid #222' }}>
              <td style={{ padding: '20px 24px', color: '#ef4444', fontWeight: 600 }}>400 Bad Request</td>
              <td style={{ padding: '20px 24px' }}>Plain text</td>
              <td style={{ padding: '20px 24px', color: '#d4d4d8', lineHeight: 1.5 }}>The token has missing or malformed claims, or the destination failed the Gateway’s safety checks.</td>
            </tr>
            <tr style={{ borderBottom: '1px solid #222' }}>
              <td style={{ padding: '20px 24px', color: '#ef4444', fontWeight: 600 }}>401 Unauthorized</td>
              <td style={{ padding: '20px 24px' }}>Plain text</td>
              <td style={{ padding: '20px 24px', color: '#d4d4d8', lineHeight: 1.5 }}>Missing, invalid, expired, or revoked experiment token, or no matching token or account record.</td>
            </tr>
            <tr style={{ borderBottom: '1px solid #222' }}>
              <td style={{ padding: '20px 24px', color: '#f59e0b', fontWeight: 600 }}>429 Too Many Requests</td>
              <td style={{ padding: '20px 24px' }}><code style={codeStyle}>rate_limit_exceeded</code> for Gateway-generated responses</td>
              <td style={{ padding: '20px 24px', color: '#d4d4d8', lineHeight: 1.5 }}>A synthetic rate-limit response, the Gateway’s per-token request limit, or a 429 from the upstream. Check the JSON policy field or correlate with an audit event to identify an injection.</td>
            </tr>
            <tr style={{ borderBottom: '1px solid #222' }}>
              <td style={{ padding: '20px 24px', color: '#ef4444', fontWeight: 600 }}>502 Bad Gateway</td>
              <td style={{ padding: '20px 24px' }}><code style={codeStyle}>bad_gateway</code> for Gateway-generated responses</td>
              <td style={{ padding: '20px 24px', color: '#d4d4d8', lineHeight: 1.5 }}>A synthetic Bad Gateway response, an upstream fetch failure, or a 502 passed through from the upstream.</td>
            </tr>
            <tr style={{ borderBottom: '1px solid #222' }}>
              <td style={{ padding: '20px 24px', color: '#ef4444', fontWeight: 600 }}>504 Gateway Timeout</td>
              <td style={{ padding: '20px 24px' }}><code style={codeStyle}>gateway_timeout</code> for the synthetic response</td>
              <td style={{ padding: '20px 24px', color: '#d4d4d8', lineHeight: 1.5 }}>The synthetic 504 policy waits about two seconds and returns a timeout response. An upstream 504 can also be passed through.</td>
            </tr>
            <tr style={{ borderBottom: '1px solid #222' }}>
              <td style={{ padding: '20px 24px', color: '#ef4444', fontWeight: 600 }}>503 Service Unavailable</td>
              <td style={{ padding: '20px 24px' }}>Plain text</td>
              <td style={{ padding: '20px 24px', color: '#d4d4d8', lineHeight: 1.5 }}>The Gateway could not check revocation state and had no acceptable cached record.</td>
            </tr>
            <tr>
              <td style={{ padding: '20px 24px', color: '#ef4444', fontWeight: 600 }}>HTTP 444</td>
              <td style={{ padding: '20px 24px' }}><code style={codeStyle}>Empty body</code></td>
              <td style={{ padding: '20px 24px', color: '#d4d4d8', lineHeight: 1.5 }}>The gateway stops upstream forwarding and intentionally returns HTTP 444 as an observable fault signal with <code style={codeStyle}>X-Chaos-Executed-Fault</code>. When recorded, the corresponding audit event contains <code style={codeStyle}>statusCode=444</code> with <code style={codeStyle}>injectedFault=444</code> in direct mode or <code style={codeStyle}>injectedFault=DROP_444</code> for a probabilistic Packet Loss hit. Confirm injection by checking <code style={codeStyle}>X-Chaos-Executed-Fault</code> and matching the response to the gateway audit record. A timeout or missing response alone is inconclusive.</td>
            </tr>
          </tbody>
        </table>

        {/* 4. AI Agent & Codex Integration */}
        <div id="agent-integration" style={{ marginBottom: '80px', scrollMarginTop: '100px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '24px' }}>
            <Terminal size={28} color="#10b981" />
            <h2 style={{ fontSize: '1.8rem', fontWeight: 700, color: '#fff', margin: 0 }}>4. AI Agent &amp; Remote MCP Integration</h2>
          </div>

          <p style={{ color: 'var(--text-secondary)', lineHeight: 1.7, fontSize: '1rem', marginBottom: '24px' }}>
            AI Coding Agents (such as <strong>Cursor</strong>, <strong>Claude Code</strong>, <strong>Codex</strong>, or <strong>Antigravity</strong>) can integrate either via the native <strong>Remote Streamable HTTP MCP endpoint</strong> (<code style={codeStyle}>https://panic.andrewwangdev.com/api/mcp</code>) or via M2M REST API + <code style={codeStyle}>SKILL.md</code> using your Account Developer API Key (<code style={codeStyle}>pd_live_...</code>).
          </p>

          <div style={{ background: '#111111', border: '1px solid #222', borderRadius: '12px', padding: '24px', marginBottom: '24px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px', color: '#10b981', fontWeight: 600, fontSize: '0.95rem' }}>
              <Code2 size={18} />
              <span>Remote MCP Server (Stateless Streamable HTTP)</span>
            </div>
            <p style={{ color: '#d4d4d8', lineHeight: 1.7, fontSize: '0.9rem', margin: '0 0 12px 0' }}>
              Endpoint: <code style={codeStyle}>POST https://panic.andrewwangdev.com/api/mcp</code> with headers <code style={codeStyle}>Authorization: Bearer $PANIC_DESIGN_API_KEY</code> and <code style={codeStyle}>Accept: application/json, text/event-stream</code> for clients that support authenticated Streamable HTTP.
            </p>
            <ul style={{ color: '#a1a1aa', paddingLeft: '20px', lineHeight: 1.8, fontSize: '0.9rem', margin: 0 }}>
              <li><strong>Tools</strong>: <code style={codeStyle}>panic_mint_chaos_token</code>, <code style={codeStyle}>panic_list_chaos_tokens</code>, <code style={codeStyle}>panic_revoke_chaos_token</code>, <code style={codeStyle}>panic_revoke_all_chaos_tokens</code>, <code style={codeStyle}>panic_get_quota_status</code>, <code style={codeStyle}>panic_query_audit_logs</code>.</li>
              <li><strong>Resources</strong>: <code style={codeStyle}>panic://specs/fault-matrix</code>, <code style={codeStyle}>panic://tokens/active</code>.</li>
              <li><strong>Prompt</strong>: <code style={codeStyle}>chaos_resilience_experiment</code>.</li>
              <li><strong>REST Parity</strong>: <code style={codeStyle}>GET /api/user/stats</code> and <code style={codeStyle}>POST /api/user/revoke-all</code> also accept <code style={codeStyle}>Authorization: Bearer $PANIC_DESIGN_API_KEY</code>.</li>
            </ul>
          </div>

          <div style={{ background: '#111111', border: '1px solid #222', borderRadius: '12px', padding: '24px', marginBottom: '32px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '16px', color: '#10b981', fontWeight: 600, fontSize: '0.95rem' }}>
              <ShieldCheck size={18} />
              <span>Agent experiment workflow</span>
            </div>
            <ol style={{ color: '#d4d4d8', paddingLeft: '20px', lineHeight: 1.8, fontSize: '0.9rem', margin: 0 }}>
              <li>Generate your Developer API Key in the user dropdown: <strong>Developer API Key ➔ Generate Key</strong>.</li>
              <li>Provide the key to your AI agent environment via the <code style={codeStyle}>PANIC_DESIGN_API_KEY</code> variable.</li>
              <li>The agent calls <code style={codeStyle}>POST /api/v1/chaos/tokens</code> to mint a chaos token with desired fault parameters.</li>
              <li>The agent tests upstream resilience by calling <code style={codeStyle}>https://gateway.andrewwangdev.com</code> with header <code style={codeStyle}>X-Chaos-Token: &lt;jwt&gt;</code>.</li>
              <li>Recorded audit events are available in the <strong style={{ color: '#10b981' }}>Audit Logs Console</strong> (<code style={codeStyle}>/logs</code>).</li>
            </ol>
          </div>

          <pre style={{
            background: '#0a0a0a',
            border: '1px solid #222',
            padding: '20px',
            borderRadius: '12px',
            fontFamily: 'var(--font-mono), monospace',
            fontSize: '0.85rem',
            color: '#a1a1aa',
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
            <Activity size={28} color="#10b981" />
            <h2 style={{ fontSize: '1.8rem', fontWeight: 700, color: '#fff', margin: 0 }}>5. Audit Logs API</h2>
          </div>

          <p style={{ color: 'var(--text-secondary)', lineHeight: 1.7, fontSize: '1rem', marginBottom: '24px' }}>
            Query recorded audit events via the control plane. Gateway writes are asynchronous and rate-limited per token. Allow time for a record to appear, and treat a missing record alone as inconclusive.
          </p>

          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '24px' }}>
            <span style={{ background: '#1e3a8a', color: '#60a5fa', padding: '4px 8px', borderRadius: '4px', fontSize: '0.8rem', fontWeight: 700, letterSpacing: '1px' }}>GET</span>
            <code style={{ fontFamily: 'var(--font-mono), monospace', color: 'var(--text-primary)', fontSize: '1.1rem' }}>/api/audit/logs</code>
          </div>

          <h3 style={{ fontSize: '1.2rem', color: 'var(--text-primary)', marginBottom: '16px' }}>Query Parameters</h3>
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.9rem', marginBottom: '32px' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid #333', color: 'var(--text-secondary)' }}>
                <th style={{ padding: '12px 0', fontWeight: 500 }}>Parameter</th>
                <th style={{ padding: '12px 0', fontWeight: 500 }}>Type</th>
                <th style={{ padding: '12px 0', fontWeight: 500 }}>Default</th>
                <th style={{ padding: '12px 0', fontWeight: 500 }}>Description</th>
              </tr>
            </thead>
            <tbody>
              <tr style={{ borderBottom: '1px solid #222' }}>
                <td style={{ padding: '16px 0' }}><code style={codeStyle}>limit</code></td>
                <td style={{ padding: '16px 0', color: '#60a5fa' }}>integer</td>
                <td style={{ padding: '16px 0', color: 'var(--text-secondary)' }}>25</td>
                <td style={{ padding: '16px 0', color: 'var(--text-primary)', lineHeight: 1.5 }}>Max records to return (1-100).</td>
              </tr>
              <tr style={{ borderBottom: '1px solid #222' }}>
                <td style={{ padding: '16px 0' }}><code style={codeStyle}>source</code></td>
                <td style={{ padding: '16px 0', color: '#60a5fa' }}>string</td>
                <td style={{ padding: '16px 0', color: 'var(--text-secondary)' }}>ALL</td>
                <td style={{ padding: '16px 0', color: 'var(--text-primary)', lineHeight: 1.5 }}>Filter by ingress origin: <code style={codeStyle}>WEB_DASHBOARD</code>, <code style={codeStyle}>AGENT_API</code> (inherited by gateway logs for REST/MCP tokens), or <code style={codeStyle}>DIRECT_DATA_PLANE</code> (legacy/direct tokens without source claim).</td>
              </tr>
              <tr style={{ borderBottom: '1px solid #222' }}>
                <td style={{ padding: '16px 0' }}><code style={codeStyle}>fault</code></td>
                <td style={{ padding: '16px 0', color: '#60a5fa' }}>string</td>
                <td style={{ padding: '16px 0', color: 'var(--text-secondary)' }}>ALL</td>
                <td style={{ padding: '16px 0', color: 'var(--text-primary)', lineHeight: 1.5 }}>Filter by injected fault: <code style={codeStyle}>latency</code>, <code style={codeStyle}>502</code>, <code style={codeStyle}>504</code>, <code style={codeStyle}>429</code>, <code style={codeStyle}>444</code>.</td>
              </tr>
              <tr style={{ borderBottom: '1px solid #222' }}>
                <td style={{ padding: '16px 0' }}><code style={codeStyle}>target</code></td>
                <td style={{ padding: '16px 0', color: '#60a5fa' }}>string</td>
                <td style={{ padding: '16px 0', color: 'var(--text-secondary)' }}>optional</td>
                <td style={{ padding: '16px 0', color: 'var(--text-primary)', lineHeight: 1.5 }}>Case-insensitive target host substring search.</td>
              </tr>
            </tbody>
          </table>

          <pre style={{
            background: '#0a0a0a',
            border: '1px solid #222',
            padding: '20px',
            borderRadius: '12px',
            fontFamily: 'var(--font-mono), monospace',
            fontSize: '0.85rem',
            color: '#a1a1aa',
            lineHeight: 1.6,
            overflowX: 'auto'
          }}>
{`curl -s "https://panic.andrewwangdev.com/api/audit/logs?limit=10&target=api.example.com" \\
  -H "Authorization: Bearer $PANIC_DESIGN_API_KEY"`}
          </pre>
        </div>

        {/* Appendix */}
        <div style={{ background: '#111111', border: '1px solid #222', borderRadius: '16px', padding: '40px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px', marginBottom: '32px' }}>
            <Microscope size={32} color="#fff" />
            <h2 style={{ fontSize: '1.8rem', fontWeight: 700, color: '#fff', margin: 0 }}>Appendix: LGPA Engine</h2>
          </div>
          
          <p style={{ color: '#a1a1aa', marginBottom: '40px', lineHeight: 1.7, fontSize: '1.05rem' }}>
            <strong style={{ color: '#fff' }}>Latency-Guided Proximity Arbitration (LGPA)</strong> models latency-aware network paths using ingress PoP geometry, target-IP coordinates, and a 15-node simulation topology. RUN shows measured Gateway telemetry alongside this model. AI What-if explores hypothetical changes.
          </p>

          <div style={{ display: 'grid', gap: '24px' }}>
            {[
              { title: "Phase 1: Model Endpoints", desc: "Use the ingress PoP and the approximate target-IP location as model endpoints." },
              { title: "Phase 2: Geodesic Linear Interpolation", desc: "Compute virtual W2 coordinate via fractional latency alpha factor." },
              { title: "Phase 3: Distance Perimeter Check", desc: "Compare the interpolated position with the 15 candidate nodes using geodesic distance." },
              { title: "Phase 4: Vector Angle Arbitration", desc: "Use the path bearing when nearby candidates have similar distances." },
              { title: "Phase 5: Modeled W2", desc: "Display the selected candidate as the modeled W2 node." }
            ].map((phase, i) => (
              <div key={i} style={{ display: 'flex', gap: '16px', alignItems: 'flex-start' }}>
                <CheckCircle2 size={24} color="#333" style={{ marginTop: '2px', flexShrink: 0 }} />
                <div>
                  <div style={{ color: '#fff', fontWeight: 600, marginBottom: '6px', fontSize: '1.1rem' }}>{phase.title}</div>
                  <div style={{ color: '#888', fontSize: '0.95rem', lineHeight: 1.5 }}>{phase.desc}</div>
                </div>
              </div>
            ))}
          </div>
        </div>

      </div>

      <style dangerouslySetInnerHTML={{__html: `
        @keyframes fadeIn {
          from { opacity: 0; transform: translateY(5px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @media (max-width: 900px) {
          div[style*="grid-template-columns: 7fr 5fr"] {
            grid-template-columns: 1fr !important;
          }
          div[style*="position: sticky"] {
            position: relative !important;
            top: 0 !important;
            margin-top: 0 !important;
          }
        }
      `}} />
    </div>
  );
}

const codeStyle = {
  fontFamily: 'var(--font-mono), monospace',
  fontSize: '0.85rem',
  background: '#1f2937', // gray-800
  padding: '4px 8px',
  borderRadius: '4px',
  color: '#e5e7eb' // gray-200
};
