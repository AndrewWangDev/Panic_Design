"use client";

import React, { useState, useEffect, useCallback } from 'react';
import { useSession } from 'next-auth/react';
import { Activity, RefreshCw, Filter, Search, Terminal, Shield, X } from 'lucide-react';
import CustomSelect from '@/app/dashboard/CustomSelect';
import { useTurnstileAuth } from '@/components/TurnstileAuthProvider';
import styles from './logs.module.css';

interface FaultPolicy {
  fault: string;
  latency?: number;
  jitter?: number;
  packetLoss?: number;
  distribution?: string;
  mutilationStrategy?: string;
}

interface LogItem {
  id: string;
  source: string;
  targetUrl: string;
  injectedFault: string;
  faultPolicy?: FaultPolicy;
  tokenId?: string | null;
  tokenHint?: string | null;
  edgeColo?: string | null;
  statusCode?: number | null;
  latencyMs?: number | null;
  rayId?: string | null;
  executedAt: string;
}

interface AuditSummary {
  totalInjections: number;
  todayInjections: number;
  totalAuditEvents?: number;
  topTargets: Array<{ target: string; count: number }>;
  faultCounts: Record<string, number>;
  sampledRecords?: number;
  isSampled?: boolean;
}

const SOURCE_OPTIONS = [
  { value: 'ALL', label: 'All Sources' },
  { value: 'WEB_DASHBOARD', label: 'Web Console' },
  { value: 'AGENT_API', label: 'AI Agent (Codex/API)' },
  { value: 'DIRECT_DATA_PLANE', label: 'Edge Ingress Gateway' },
];

const FAULT_OPTIONS = [
  { value: 'ALL', label: 'All Fault Outcomes' },
  { value: 'latency', label: 'Latency Policy Family (All Outcomes)' },
  { value: 'DROP_444', label: 'Probabilistic Drop (444)' },
  { value: 'MUTATION:Type Poisoning', label: 'Mutation: Type Poisoning' },
  { value: 'MUTATION:Unexpected EOF', label: 'Mutation: Unexpected EOF' },
  { value: 'MUTATION:Empty Shell', label: 'Mutation: Empty Shell' },
  { value: '502', label: '502 Bad Gateway' },
  { value: '504', label: '504 Gateway Timeout' },
  { value: '429', label: '429 Rate Limit' },
  { value: '444', label: 'HTTP 444 Loss Signal' },
  { value: 'NO_FAULT_TRIGGERED', label: 'No Fault Triggered' },
  { value: 'PASSTHROUGH', label: 'Policy Passthrough' },
  { value: 'UPSTREAM_ERROR', label: 'Natural Upstream Error' },
  { value: 'TOKEN_MINTED', label: 'Token Minted' },
  { value: 'TOKEN_REVOKED', label: 'Token Revoked' },
];

function formatDateTime(iso: string): { time: string; date: string } {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return { time: '--:--', date: '----' };
  const pad = (n: number) => (n < 10 ? `0${n}` : String(n));
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return { time, date };
}

function renderFaultBadges(log: LogItem) {
  const policy = log.faultPolicy;
  const fault = policy?.fault || log.injectedFault;

  if (fault === 'TOKEN_MINTED') {
    return <span className={styles.badgeGreen}>Token Minted</span>;
  }
  if (fault === 'TOKEN_REVOKED') {
    return <span className={styles.badgeNeutral}>Token Revoked</span>;
  }
  if (fault === 'PASSTHROUGH' || fault === 'FAIL_OPEN') {
    return <span className={styles.badgeGreen}>Passthrough</span>;
  }
  if (fault === 'PASSTHROUGH_UPSTREAM_ERROR') {
    return <span className={styles.badgeNeutral}>Passthrough (Upstream Error)</span>;
  }
  if (fault === 'UPSTREAM_ERROR') {
    return <span className={styles.badgeNeutral}>Upstream Error (502)</span>;
  }
  if (fault === 'NO_FAULT_TRIGGERED') {
    return <span className={styles.badgeGreen}>No Fault Triggered</span>;
  }
  if (fault === 'DROP_444') {
    return <span className={styles.badgeRed}>Dropped (444)</span>;
  }
  if (fault.startsWith('MUTATION:')) {
    const strategy = fault.slice('MUTATION:'.length);
    const delayMs = log.latencyMs ?? 0;
    return (
      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
        {delayMs > 0 && <span className={styles.badgeAmber}>Lat: {delayMs}ms</span>}
        <span className={styles.badgeRed}>{strategy}</span>
      </div>
    );
  }
  if (fault === '502') {
    return <span className={styles.badgeRed}>502 Bad Gateway</span>;
  }
  if (fault === '504') {
    return <span className={styles.badgeRed}>504 Gateway Timeout</span>;
  }
  if (fault === '429') {
    return <span className={styles.badgeAmber}>429 Rate Limit</span>;
  }
  if (fault === '444') {
    return <span className={styles.badgeRed}>HTTP 444 Loss Signal</span>;
  }
  if (fault === 'latency') {
    const executedLat = log.latencyMs ?? policy?.latency ?? 0;
    const jit = policy?.jitter ?? 0;
    const drop = policy?.packetLoss ?? 0;
    const dist = policy?.distribution;
    const mut = policy?.mutilationStrategy;
    const policyParts: string[] = [];
    if (jit > 0) policyParts.push(`Jit ±${jit}ms`);
    if (dist) policyParts.push(dist);
    if (drop > 0) policyParts.push(`Drop ${drop}%`);
    if (mut && mut !== 'None') policyParts.push(mut);

    return (
      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
        <span className={styles.badgeAmber}>Lat: {executedLat}ms</span>
        {policyParts.length > 0 && (
          <span
            className={styles.badgeNeutral}
            title="Configured token policy (does not imply drop or mutation executed on this request)"
          >
            Configured Policy: {policyParts.join(' · ')}
          </span>
        )}
      </div>
    );
  }

  return <span className={styles.badgeNeutral}>{fault}</span>;
}

function getBreakdownBadgeProps(facet: string, count: number) {
  let label = `${facet}: ${count}`;
  let badgeClass = styles.badgeNeutral;

  if (facet === 'latency') {
    label = `Lat: ${count}`;
    badgeClass = styles.badgeAmber;
  } else if (facet === 'jitter') {
    label = `Jit: ${count}`;
    badgeClass = styles.badgeAmber;
  } else if (facet === 'drop') {
    label = `Drop: ${count}`;
    badgeClass = styles.badgeRed;
  } else if (facet === '502' || facet === '504' || facet === '444') {
    label = `${facet}: ${count}`;
    badgeClass = styles.badgeRed;
  } else if (facet === '429') {
    label = `429: ${count}`;
    badgeClass = styles.badgeAmber;
  } else if (facet === 'Unexpected EOF') {
    label = `EOF: ${count}`;
    badgeClass = styles.badgeRed;
  } else if (facet === 'Type Poisoning') {
    label = `Poison: ${count}`;
    badgeClass = styles.badgeRed;
  } else if (facet === 'Empty Shell') {
    label = `Empty: ${count}`;
    badgeClass = styles.badgeRed;
  } else if (facet === 'TOKEN_MINTED') {
    label = `Minted: ${count}`;
    badgeClass = styles.badgeGreen;
  } else if (facet === 'PASSTHROUGH' || facet === 'FAIL_OPEN') {
    label = `Pass: ${count}`;
    badgeClass = styles.badgeGreen;
  } else if (facet === 'TOKEN_REVOKED') {
    label = `Revoked: ${count}`;
    badgeClass = styles.badgeNeutral;
  } else if (facet === 'Normal' || facet === 'Uniform' || facet === 'Spikes') {
    label = `${facet}: ${count}`;
    badgeClass = styles.badgeCyan;
  }

  return { label, badgeClass };
}

export default function AuditLogsPage() {
  const { data: session, status } = useSession();
  const { signInWithTurnstile, isSigningIn, loginError } = useTurnstileAuth();
  const isLoggedIn = status === 'authenticated' && !!session?.user;

  const [logs, setLogs] = useState<LogItem[]>([]);
  const [summary, setSummary] = useState<AuditSummary | null>(null);
  const [hasLoadedLogs, setHasLoadedLogs] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const isLoading = status === 'loading' || (isLoggedIn && !hasLoadedLogs);

  // Filters
  const [sourceFilter, setSourceFilter] = useState('ALL');
  const [faultFilter, setFaultFilter] = useState('ALL');
  const [targetSearch, setTargetSearch] = useState('');

  const fetchLogs = useCallback(async (isManual = false) => {
    if (!isLoggedIn) return;
    if (isManual) setIsRefreshing(true);

    try {
      const params = new URLSearchParams({ limit: '50' });
      if (sourceFilter !== 'ALL') params.set('source', sourceFilter);
      if (faultFilter !== 'ALL') params.set('fault', faultFilter);
      if (targetSearch.trim()) params.set('target', targetSearch.trim());

      const res = await fetch(`/api/audit/logs?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        if (data.success) {
          setLogs(data.logs || []);
          setSummary(data.summary || null);
        }
      }
    } catch (err) {
      console.error('Failed to fetch audit logs:', err);
    } finally {
      setHasLoadedLogs(true);
      if (isManual) setIsRefreshing(false);
    }
  }, [isLoggedIn, sourceFilter, faultFilter, targetSearch]);

  useEffect(() => {
    if (!isLoggedIn) return;
    let cancelled = false;
    const loadInitial = async () => {
      try {
        const params = new URLSearchParams({ limit: '50' });
        if (sourceFilter !== 'ALL') params.set('source', sourceFilter);
        if (faultFilter !== 'ALL') params.set('fault', faultFilter);
        if (targetSearch.trim()) params.set('target', targetSearch.trim());

        const res = await fetch(`/api/audit/logs?${params.toString()}`);
        if (!cancelled && res.ok) {
          const data = await res.json();
          if (data.success) {
            setLogs(data.logs || []);
            setSummary(data.summary || null);
          }
        }
      } catch (err) {
        console.error('Failed to fetch audit logs:', err);
      } finally {
        if (!cancelled) setHasLoadedLogs(true);
      }
    };
    void loadInitial();
    return () => {
      cancelled = true;
    };
  }, [isLoggedIn, sourceFilter, faultFilter, targetSearch]);

  // Auto-refresh interval with Page Visibility API support
  useEffect(() => {
    if (!isLoggedIn || !autoRefresh) return;

    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      fetchLogs(false);
    }, 6000);

    const handleVisibility = () => {
      if (!document.hidden) {
        fetchLogs(false);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [isLoggedIn, autoRefresh, fetchLogs]);

  if (status === 'loading' || (isLoading && isLoggedIn)) {
    return (
      <div className={styles.container}>
        <div style={{ padding: '80px 0', textAlign: 'center', color: 'var(--text-secondary)' }}>
          <Activity size={32} className="animate-spin" style={{ margin: '0 auto 16px', opacity: 0.6 }} />
          <p>Connecting to Cloudflare D1 distributed audit telemetry...</p>
        </div>
      </div>
    );
  }

  if (!isLoggedIn) {
    return (
      <div className={styles.container}>
        <div className={styles.headerSection}>
          <div className={styles.titleArea}>
            <h1>
              <Activity size={26} color="#10b981" />
              <span>Audit & Telemetry Logs</span>
            </h1>
            <p className={styles.subtitle}>Unified historical log trail for Web UI, Agent API, and Edge Ingress</p>
          </div>
        </div>

        <div style={{
          background: 'var(--dash-card-bg, rgba(255, 255, 255, 0.02))',
          border: '1px solid var(--dash-card-border, rgba(255, 255, 255, 0.08))',
          borderRadius: '16px',
          padding: '60px 24px',
          textAlign: 'center',
          maxWidth: '560px',
          margin: '40px auto'
        }}>
          <Shield size={48} color="#10b981" style={{ margin: '0 auto 20px', opacity: 0.8 }} />
          <h2 style={{ fontSize: '20px', fontWeight: 600, margin: '0 0 8px' }}>Sign in to View Audit Trail</h2>
          <p style={{ color: 'var(--text-secondary)', fontSize: '14px', marginBottom: '24px', lineHeight: 1.6 }}>
            Every chaos token minted via Web or Agent API, as well as traffic hitting our Data Plane gateway, produces structured logs linked to your account.
          </p>
          {loginError && (
            <p style={{ color: '#f87171', fontSize: '13px', marginBottom: '16px' }}>
              {loginError}
            </p>
          )}
          <button
            className="btn-primary"
            style={{ padding: '10px 24px', fontSize: '14px', cursor: isSigningIn ? 'wait' : 'pointer', opacity: isSigningIn ? 0.7 : 1 }}
            disabled={isSigningIn}
            onClick={() => void signInWithTurnstile('/logs')}
          >
            {isSigningIn ? 'Verifying Security...' : 'Sign in with GitHub'}
          </button>
        </div>
      </div>
    );
  }

  const topHost = summary?.topTargets?.[0]?.target || 'N/A';
  const topHostCount = summary?.topTargets?.[0]?.count || 0;

  return (
    <div className={styles.container}>
      {/* Header */}
      <div className={styles.headerSection}>
        <div className={styles.titleArea}>
          <h1>
            <Activity size={28} color="#10b981" />
            <span>Audit & Telemetry Logs</span>
            <span className={styles.liveTag}>
              <div className={styles.liveDot} />
              Live Ingress
            </span>
          </h1>
          <p className={styles.subtitle}>
            Recorded events from the Web Console, Agent API, and Gateway
          </p>
        </div>

        <div className={styles.headerActions}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--text-secondary)', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={autoRefresh}
              onChange={(e) => setAutoRefresh(e.target.checked)}
              style={{ accentColor: '#10b981' }}
            />
            Auto-refresh (6s)
          </label>
          <button className={styles.refreshBtn} onClick={() => fetchLogs(true)} disabled={isRefreshing}>
            <RefreshCw size={13} className={isRefreshing ? 'animate-spin' : ''} />
            <span>{isRefreshing ? 'Refreshing...' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className={styles.kpiGrid}>
        <div className={styles.kpiCard}>
          <div className={styles.kpiLabel}>Executed Fault Injections</div>
          <div className={styles.kpiValue}>{summary?.totalInjections ?? 0}</div>
          <div className={styles.kpiSub} title="Excludes token lifecycle, passthrough, no-fault, and upstream error records. Daily Data Plane Cron targets removal of records older than 180 days in bounded batches of 500 (max 5,000/day)">
            Actual gateway faults{typeof summary?.totalAuditEvents === 'number' ? ` (${summary.totalAuditEvents} total audit events)` : ''} · 180-day target retention
          </div>
        </div>

        <div className={styles.kpiCard}>
          <div className={styles.kpiLabel}>Today&apos;s Executed Faults</div>
          <div className={styles.kpiValue} style={{ color: '#10b981' }}>
            {summary?.todayInjections ?? 0}
          </div>
          <div className={styles.kpiSub}>Actual fault injections executed since UTC 00:00</div>
        </div>

        <div className={styles.kpiCard}>
          <div className={styles.kpiLabel}>Top Target Host</div>
          <div className={`${styles.kpiValue} ${styles.kpiHost}`}>
            {topHost.split(/(?<=\.)/).map((label, index) => (
              <React.Fragment key={index}>
                {index > 0 && <wbr />}
                {label}
              </React.Fragment>
            ))}
          </div>
          <div className={styles.kpiSub}>
            {topHostCount > 0 ? `${topHostCount} requests directed here` : 'No traffic recorded'}
            {summary?.isSampled && (
              <span style={{ display: 'block', fontSize: '11px', color: '#9ca3af', marginTop: '2px' }}>
                Sampled from recent {summary.sampledRecords ?? 500} records
              </span>
            )}
          </div>
        </div>

        <div className={styles.kpiCard}>
          <div className={styles.kpiLabel}>
            Executed Fault Breakdown
            {summary?.isSampled && (
              <span style={{ fontSize: '11px', color: '#9ca3af', marginLeft: '6px', fontWeight: 'normal' }}>
                (recent {summary.sampledRecords ?? 500})
              </span>
            )}
          </div>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '6px' }}>
            {Object.entries(summary?.faultCounts || {}).slice(0, 8).map(([f, count]) => {
              const { label, badgeClass } = getBreakdownBadgeProps(f, count);
              return (
                <span key={f} className={badgeClass} style={{ fontSize: '11px', padding: '2px 7px' }}>
                  {label}
                </span>
              );
            })}
            {Object.keys(summary?.faultCounts || {}).length === 0 && (
              <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>None yet</span>
            )}
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className={styles.filterBar}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--text-secondary)' }}>
          <Filter size={14} />
          <span style={{ fontSize: '12px', fontWeight: 600 }}>Filter:</span>
        </div>

        <div className={styles.filterSelectWrapper}>
          <CustomSelect
            options={SOURCE_OPTIONS}
            value={sourceFilter}
            onChange={(val) => setSourceFilter(val)}
          />
        </div>

        <div className={styles.filterSelectWrapper} style={{ minWidth: '200px' }}>
          <CustomSelect
            options={FAULT_OPTIONS}
            value={faultFilter}
            onChange={(val) => setFaultFilter(val)}
          />
        </div>

        <div className={styles.searchContainer}>
          <div className={styles.searchIconWrapper}>
            <Search size={14} />
          </div>
          <input
            type="text"
            className={styles.searchInput}
            placeholder="Search target host (e.g. example.com)..."
            value={targetSearch}
            onChange={(e) => setTargetSearch(e.target.value)}
          />
          {targetSearch && (
            <button
              onClick={() => setTargetSearch('')}
              className={styles.clearSearchBtn}
              title="Clear search"
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      {/* Logs Table */}
      <div className={styles.tableCard}>
        <div className={styles.tableContainer}>
          {logs.length === 0 ? (
            <div className={styles.emptyState}>
              <Terminal size={36} style={{ margin: '0 auto 12px', opacity: 0.4 }} />
              <h3>No matching audit logs found</h3>
              <p>Trigger a fault injection from the Dashboard or via Codex Skill to record telemetry events.</p>
            </div>
          ) : (
            <table className={styles.logsTable}>
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>Source</th>
                  <th>Target Host</th>
                  <th>Injected Fault Policy</th>
                  <th>PoP</th>
                  <th>Token Hint</th>
                  <th>Ray ID</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((log) => {
                  const dt = formatDateTime(log.executedAt);
                  const sourceClass =
                    log.source === 'AGENT_API'
                      ? styles.sourceAgent
                      : log.source === 'WEB_DASHBOARD'
                      ? styles.sourceWeb
                      : styles.sourceEdge;

                  let displayHost = log.targetUrl;
                  try {
                    if (displayHost.startsWith('http://') || displayHost.startsWith('https://')) {
                      displayHost = new URL(displayHost).hostname;
                    }
                  } catch {}

                  const isKnownColo =
                    log.edgeColo &&
                    log.edgeColo !== 'GLOBAL-EDGE' &&
                    log.edgeColo !== 'UNKNOWN' &&
                    log.edgeColo !== 'ANYCAST';

                  return (
                    <tr key={log.id}>
                      <td className={styles.timeCol}>
                        <span>{dt.time}</span> <span style={{ opacity: 0.5, fontSize: '10px' }}>{dt.date}</span>
                      </td>
                      <td>
                        <span className={`${styles.badgeSource} ${sourceClass}`}>
                          {log.source === 'AGENT_API' ? 'AI Agent' : log.source === 'WEB_DASHBOARD' ? 'Web UI' : 'Edge Ingress'}
                        </span>
                      </td>
                      <td className={styles.targetCol} title={log.targetUrl}>
                        {displayHost}
                      </td>
                      <td>
                        {renderFaultBadges(log)}
                      </td>
                      <td>
                        {isKnownColo ? (
                          <span className={styles.coloTagActive}>
                            <span className={styles.coloDot} />
                            {log.edgeColo}
                          </span>
                        ) : (
                          <span className={styles.coloTag}>{log.edgeColo || 'GLOBAL-EDGE'}</span>
                        )}
                      </td>
                      <td style={{ fontFamily: 'var(--font-mono)', fontSize: '11px', color: 'var(--text-secondary)' }}>
                        {log.tokenHint || '-'}
                      </td>
                      <td style={{ fontFamily: 'var(--font-mono)', fontSize: '11px', color: '#64748b' }}>
                        {log.rayId ? (log.rayId.includes('-') ? log.rayId.split('-')[0].slice(0, 10) + '...' : log.rayId.slice(0, 10) + '...') : '-'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
