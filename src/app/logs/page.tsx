"use client";

import { useLanguage } from '@/components/LanguageProvider';
import { localizeText, type MessageKey, type Translate } from '@/lib/i18n';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useSession } from 'next-auth/react';
import { Activity, RefreshCw, Filter, Search, Terminal, Shield, X, Copy, Check, AlertCircle } from 'lucide-react';
import CustomSelect from '@/app/dashboard/CustomSelect';
import { useTurnstileAuth } from '@/components/TurnstileAuthProvider';
import { writeTextToClipboard } from '@/components/AgentSkillModal';
import { createAuditLogsPoller, type AuditLogsPoller } from '@/lib/auditLogsPoller';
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
  { value: 'WEB_DASHBOARD', label: 'Web Dashboard' },
  { value: 'AGENT_API', label: 'AI Agent (API/MCP)' },
  { value: 'DIRECT_DATA_PLANE', label: 'Edge Gateway' },
] satisfies { value: string; label: MessageKey }[];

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
] satisfies { value: string; label: MessageKey }[];

function formatDateTime(iso: string): { time: string; date: string } {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return { time: '--:--', date: '----' };
  const pad = (n: number) => (n < 10 ? `0${n}` : String(n));
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return { time, date };
}

function renderFaultBadges(log: LogItem, t: Translate) {
  const policy = log.faultPolicy;
  const fault = policy?.fault || log.injectedFault;

  if (fault === 'TOKEN_MINTED') {
    return <span className={styles.badgeGreen}>{t("Token Minted")}</span>;
  }
  if (fault === 'TOKEN_REVOKED') {
    return <span className={styles.badgeNeutral}>{t("Token Revoked")}</span>;
  }
  if (fault === 'PASSTHROUGH' || fault === 'FAIL_OPEN') {
    return <span className={styles.badgeGreen}>{t("Passthrough")}</span>;
  }
  if (fault === 'PASSTHROUGH_UPSTREAM_ERROR') {
    return <span className={styles.badgeNeutral}>{t("Passthrough (Upstream Error)")}</span>;
  }
  if (fault === 'UPSTREAM_ERROR') {
    return <span className={styles.badgeNeutral}>{t("Upstream Error (502)")}</span>;
  }
  if (fault === 'NO_FAULT_TRIGGERED') {
    return <span className={styles.badgeGreen}>{t("No Fault Triggered")}</span>;
  }
  if (fault === 'DROP_444') {
    return <span className={styles.badgeRed}>{t("Dropped (444)")}</span>;
  }
  if (fault.startsWith('MUTATION:')) {
    const strategy = fault.slice('MUTATION:'.length);
    const delayMs = log.latencyMs ?? 0;
    return (
      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
        {delayMs > 0 && <span className={styles.badgeAmber}>{t("Lat: {time}ms", { time: delayMs })}</span>}
        <span className={styles.badgeRed}>{localizeText(t, strategy)}</span>
      </div>
    );
  }
  if (fault === '502') {
    return <span className={styles.badgeRed}>{t("502 Bad Gateway")}</span>;
  }
  if (fault === '504') {
    return <span className={styles.badgeRed}>{t("504 Gateway Timeout")}</span>;
  }
  if (fault === '429') {
    return <span className={styles.badgeAmber}>{t("429 Rate Limit")}</span>;
  }
  if (fault === '444') {
    return <span className={styles.badgeRed}>{t("HTTP 444 Loss Signal")}</span>;
  }
  if (fault === 'latency') {
    const executedLat = log.latencyMs ?? policy?.latency ?? 0;
    const jit = policy?.jitter ?? 0;
    const drop = policy?.packetLoss ?? 0;
    const dist = policy?.distribution;
    const mut = policy?.mutilationStrategy;
    const policyParts: string[] = [];
    if (jit > 0) policyParts.push(t("Jit ±{time}ms", { time: jit }));
    if (dist) policyParts.push(localizeText(t, dist));
    if (drop > 0) policyParts.push(t("Drop {rate}%", { rate: drop }));
    if (mut && mut !== 'None') policyParts.push(localizeText(t, mut));

    return (
      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
        <span className={styles.badgeAmber}>{t("Lat: {time}ms", { time: executedLat })}</span>
        {policyParts.length > 0 && (
          <span
            className={styles.badgeNeutral}
            title={t("Configured token policy (does not imply drop or mutation executed on this request)")}
          >
            {t("Configured Policy:")} {policyParts.join(' · ')}
          </span>
        )}
      </div>
    );
  }

  return <span className={styles.badgeNeutral}>{fault}</span>;
}

function getBreakdownBadgeProps(facet: string, count: number, t: Translate) {
  let label = `${facet}: ${count}`;
  let badgeClass = styles.badgeNeutral;

  if (facet === 'latency') {
    label = t("Lat: {count}", { count });
    badgeClass = styles.badgeAmber;
  } else if (facet === 'jitter') {
    label = t("Jit: {count}", { count });
    badgeClass = styles.badgeAmber;
  } else if (facet === 'drop') {
    label = t("Drop: {count}", { count });
    badgeClass = styles.badgeRed;
  } else if (facet === '502' || facet === '504' || facet === '444') {
    label = `${facet}: ${count}`;
    badgeClass = styles.badgeRed;
  } else if (facet === '429') {
    label = `429: ${count}`;
    badgeClass = styles.badgeAmber;
  } else if (facet === 'Unexpected EOF') {
    label = t("EOF: {count}", { count });
    badgeClass = styles.badgeRed;
  } else if (facet === 'Type Poisoning') {
    label = t("Poison: {count}", { count });
    badgeClass = styles.badgeRed;
  } else if (facet === 'Empty Shell') {
    label = t("Empty: {count}", { count });
    badgeClass = styles.badgeRed;
  } else if (facet === 'TOKEN_MINTED') {
    label = t("Minted: {count}", { count });
    badgeClass = styles.badgeGreen;
  } else if (facet === 'PASSTHROUGH' || facet === 'FAIL_OPEN') {
    label = t("Pass: {count}", { count });
    badgeClass = styles.badgeGreen;
  } else if (facet === 'TOKEN_REVOKED') {
    label = t("Revoked: {count}", { count });
    badgeClass = styles.badgeNeutral;
  } else if (facet === 'Normal' || facet === 'Uniform' || facet === 'Spikes') {
    label = `${t(facet)}: ${count}`;
    badgeClass = styles.badgeCyan;
  }

  return { label, badgeClass };
}

export default function AuditLogsPage() {
  const { t } = useLanguage();
  const { data: session, status } = useSession();
  const { signInWithTurnstile, isSigningIn, loginError } = useTurnstileAuth();
  const isLoggedIn = status === 'authenticated' && !!session?.user;

  const [logs, setLogs] = useState<LogItem[]>([]);
  const [summary, setSummary] = useState<AuditSummary | null>(null);
  const [hasLoadedLogs, setHasLoadedLogs] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [copiedRayId, setCopiedRayId] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const isLoading = status === 'loading' || (isLoggedIn && !hasLoadedLogs);

  // Filters
  const [sourceFilter, setSourceFilter] = useState('ALL');
  const [faultFilter, setFaultFilter] = useState('ALL');
  const [targetSearch, setTargetSearch] = useState('');
  const [debouncedTargetSearch, setDebouncedTargetSearch] = useState('');
  const sessionUserKey = isLoggedIn
    ? (session?.user?.id ?? session?.user?.email ?? session?.user?.name ?? 'authenticated')
    : null;
  const pollerRef = useRef<AuditLogsPoller | null>(null);

  useEffect(() => {
    if (targetSearch === '') return;
    const timer = setTimeout(() => {
      setDebouncedTargetSearch(targetSearch);
    }, 350);
    return () => clearTimeout(timer);
  }, [targetSearch]);

  useEffect(() => {
    const poller = createAuditLogsPoller<LogItem, AuditSummary>({
      fetchLogs: async (url, signal) => {
        const res = await fetch(url, { signal });
        if (res.status === 429) {
          throw new Error('RATE_LIMITED');
        }
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const payload = (await res.json()) as {
          success?: boolean;
          error?: string;
          logs?: LogItem[];
          summary?: AuditSummary | null;
        };
        if (!payload.success) {
          throw new Error(payload.error || 'Failed to load audit logs');
        }
        return payload;
      },
      onData: ({ logs: nextLogs, summary: nextSummary }) => {
        setFetchError(null);
        setLogs(nextLogs);
        setSummary(nextSummary);
      },
      onSettled: () => {
        setHasLoadedLogs(true);
      },
      onRefreshingChange: (refreshing) => {
        setIsRefreshing(refreshing);
      },
      onError: (err) => {
        const isRateLimited = err instanceof Error && err.message === 'RATE_LIMITED';
        if (!isRateLimited) {
          console.error('Failed to fetch audit logs:', err);
        }
        setFetchError(isRateLimited ? 'RATE_LIMITED' : 'Could not load audit logs');
      },
      onReset: () => {
        setLogs([]);
        setSummary(null);
        setFetchError(null);
        setHasLoadedLogs(false);
        setIsRefreshing(false);
      },
      pollIntervalMs: 6000,
    });

    pollerRef.current = poller;
    const handleVisibility = () => {
      poller.handleVisibilityChange();
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      poller.dispose();
      if (pollerRef.current === poller) {
        pollerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    pollerRef.current?.setAutoRefresh(autoRefresh);
  }, [autoRefresh]);

  useEffect(() => {
    void pollerRef.current?.syncSessionAndQuery({
      active: isLoggedIn,
      userKey: sessionUserKey,
      query: {
        sourceFilter,
        faultFilter,
        targetSearch: debouncedTargetSearch,
      },
    });
  }, [isLoggedIn, sessionUserKey, sourceFilter, faultFilter, debouncedTargetSearch]);

  const handleManualRefresh = useCallback(() => {
    if (!isLoggedIn) return;
    void pollerRef.current?.refreshManual();
  }, [isLoggedIn]);

  const handleCopyRayId = useCallback(async (rayId: string) => {
    const ok = await writeTextToClipboard(rayId);
    if (!ok) return;
    setCopiedRayId(rayId);
    setTimeout(() => {
      setCopiedRayId((prev) => (prev === rayId ? null : prev));
    }, 1500);
  }, []);

  if (status === 'loading' || (isLoading && isLoggedIn)) {
    return (
      <div className={styles.container}>
        <div style={{ padding: '80px 0', textAlign: 'center', color: 'var(--text-secondary)' }}>
          <Activity size={32} className="animate-spin" style={{ margin: '0 auto 16px', opacity: 0.6 }} />
          <p>{t("Connecting to Cloudflare D1 distributed audit telemetry...")}</p>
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
              <span>{t("Audit & Telemetry Logs")}</span>
            </h1>
            <p className={styles.subtitle}>{t("Unified historical log trail for Web UI, Agent API, and Edge Ingress")}</p>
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
          <h2 style={{ fontSize: '20px', fontWeight: 600, margin: '0 0 8px' }}>{t("Sign in to View Audit Trail")}</h2>
          <p style={{ color: 'var(--text-secondary)', fontSize: '14px', marginBottom: '24px', lineHeight: 1.6 }}>
            {t("Every chaos token minted via Web or Agent API, as well as traffic hitting our Data Plane gateway, produces structured logs linked to your account.")}
          </p>
          {loginError && (
            <p style={{ color: '#f87171', fontSize: '13px', marginBottom: '16px' }}>
              {localizeText(t, loginError)}
            </p>
          )}
          <button
            type="button"
            className={`btn-primary ${styles.signInGateBtn}`}
            style={{ cursor: isSigningIn ? 'wait' : 'pointer', opacity: isSigningIn ? 0.7 : 1 }}
            disabled={isSigningIn}
            onClick={() => void signInWithTurnstile('/logs')}
          >
            {isSigningIn ? t("Verifying Security...") : t("Sign in with GitHub")}
          </button>
        </div>
      </div>
    );
  }

  const topHost = summary?.topTargets?.[0]?.target || '—';
  const topHostCount = summary?.topTargets?.[0]?.count || 0;

  return (
    <div className={styles.container}>
      {/* Header */}
      <div className={styles.headerSection}>
        <div className={styles.titleArea}>
          <h1>
            <Activity size={28} color="#10b981" />
            <span>{t("Audit & Telemetry Logs")}</span>
            <span className={styles.liveTag}>
              <div className={styles.liveDot} />
              {t("Live Ingress")}
            </span>
          </h1>
          <p className={styles.subtitle}>
            {t("Recorded events from the Web Console, Agent API, and Gateway")}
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
            {t("Auto-refresh (6s)")}
          </label>
          <button className={styles.refreshBtn} onClick={handleManualRefresh} disabled={isRefreshing}>
            <RefreshCw size={13} className={isRefreshing ? 'animate-spin' : ''} />
            <span>{isRefreshing ? t("Refreshing...") : t("Refresh")}</span>
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className={styles.kpiGrid}>
        <div className={styles.kpiCard}>
          <div className={styles.kpiLabel}>{t("Executed Fault Injections")}</div>
          <div className={styles.kpiValue}>{summary?.totalInjections ?? 0}</div>
          <div className={styles.kpiSub} title={t("Excludes token lifecycle, passthrough, no-fault, and upstream error records. Daily Data Plane Cron targets removal of records older than 180 days in bounded batches of 500 (max 5,000/day)")}>
            {t("Actual gateway faults")}{typeof summary?.totalAuditEvents === 'number' && <> {t("({count} total audit events)", { count: summary.totalAuditEvents })}</>} {t("· 180-day target retention")}
          </div>
        </div>

        <div className={styles.kpiCard}>
          <div className={styles.kpiLabel}>{t("Today's Executed Faults")}</div>
          <div className={styles.kpiValue} style={{ color: '#10b981' }}>
            {summary?.todayInjections ?? 0}
          </div>
          <div className={styles.kpiSub}>{t("Actual fault injections executed since UTC 00:00")}</div>
        </div>

        <div className={styles.kpiCard}>
          <div className={styles.kpiLabel}>{t("Top Target Host")}</div>
          <div className={`${styles.kpiValue} ${styles.kpiHost}`}>
            {topHost.split(/(?<=\.)/).map((label, index) => (
              <React.Fragment key={index}>
                {index > 0 && <wbr />}
                {label}
              </React.Fragment>
            ))}
          </div>
          <div className={styles.kpiSub}>
            {topHostCount > 0 ? t("{count} requests directed here", { count: topHostCount }) : t("No traffic recorded")}
            {summary?.isSampled && (
              <span style={{ display: 'block', fontSize: '11px', color: '#9ca3af', marginTop: '2px' }}>
                {t("Sampled from recent {count} records", { count: summary.sampledRecords ?? 500 })}
              </span>
            )}
          </div>
        </div>

        <div className={styles.kpiCard}>
          <div className={styles.kpiLabel}>
            {t("Executed Fault Breakdown")}
            {summary?.isSampled && (
              <span style={{ fontSize: '11px', color: '#9ca3af', marginLeft: '6px', fontWeight: 'normal' }}>
                {t("(recent {count})", { count: summary.sampledRecords ?? 500 })}
              </span>
            )}
          </div>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '6px' }}>
            {Object.entries(summary?.faultCounts || {}).slice(0, 8).map(([f, count]) => {
              const { label, badgeClass } = getBreakdownBadgeProps(f, count, t);
              return (
                <span key={f} className={badgeClass} style={{ fontSize: '11px', padding: '2px 7px' }}>
                  {label}
                </span>
              );
            })}
            {Object.keys(summary?.faultCounts || {}).length === 0 && (
              <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{t("None yet")}</span>
            )}
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className={styles.filterBar}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--text-secondary)' }}>
          <Filter size={14} />
          <span style={{ fontSize: '12px', fontWeight: 600 }}>{t("Filter:")}</span>
        </div>

        <div className={styles.filterSelectWrapper}>
          <CustomSelect
            options={SOURCE_OPTIONS.map(({ value, label }) => ({ value, label: t(label) }))}
            value={sourceFilter}
            onChange={(val) => setSourceFilter(val)}
            ariaLabel={t("Source")}
          />
        </div>

        <div className={styles.faultSelectWrapper}>
          <CustomSelect
            options={FAULT_OPTIONS.map(({ value, label }) => ({ value, label: t(label) }))}
            value={faultFilter}
            onChange={(val) => setFaultFilter(val)}
            ariaLabel={t("Injected Fault Policy")}
          />
        </div>

        <div className={styles.searchContainer}>
          <div className={styles.searchIconWrapper}>
            <Search size={14} />
          </div>
          <input
            type="text"
            className={styles.searchInput}
            placeholder={t("Search target host (e.g. example.com)...")}
            value={targetSearch}
            onChange={(e) => {
              const next = e.target.value;
              setTargetSearch(next);
              if (next === '') {
                setDebouncedTargetSearch('');
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                setDebouncedTargetSearch(targetSearch);
              }
            }}
          />
          {targetSearch && (
            <button
              onClick={() => {
                setTargetSearch('');
                setDebouncedTargetSearch('');
              }}
              className={styles.clearSearchBtn}
              title={t("Clear search")}
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      {/* Stale-data refresh error banner */}
      {fetchError && logs.length > 0 && (
        <div role="alert" className={styles.errorBanner}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
            <AlertCircle size={15} />
            {fetchError === 'RATE_LIMITED'
              ? t("Audit log query rate limit reached. Showing the last loaded records — please pause briefly before searching again.")
              : t("Could not refresh audit logs. Showing the last loaded records.")}
          </span>
          <button type="button" className={styles.retryBtn} onClick={handleManualRefresh} disabled={isRefreshing}>
            <RefreshCw size={13} className={isRefreshing ? 'animate-spin' : ''} />
            <span>{t("Retry")}</span>
          </button>
        </div>
      )}

      {/* Logs Table */}
      <div className={styles.tableCard}>
        <div className={styles.tableContainer}>
          {fetchError && logs.length === 0 ? (
            <div role="alert" className={styles.errorState}>
              <AlertCircle size={36} style={{ margin: '0 auto 12px', color: '#ef4444' }} />
              <h3>{fetchError === 'RATE_LIMITED' ? t("Rate limit exceeded") : t("Could not load audit logs")}</h3>
              <p>
                {fetchError === 'RATE_LIMITED'
                  ? t("Too many audit log queries in a short period. Pause briefly and try again.")
                  : t("Check your connection or try refreshing. Your filters are preserved.")}
              </p>
              <button type="button" className={styles.retryBtn} onClick={handleManualRefresh} disabled={isRefreshing}>
                <RefreshCw size={14} className={isRefreshing ? 'animate-spin' : ''} />
                <span>{t("Retry")}</span>
              </button>
            </div>
          ) : logs.length === 0 ? (
            <div className={styles.emptyState}>
              <Terminal size={36} style={{ margin: '0 auto 12px', opacity: 0.4 }} />
              <h3>{t("No matching audit logs found")}</h3>
              <p>{t("Trigger a fault injection from the Dashboard or via Codex Skill to record telemetry events.")}</p>
            </div>
          ) : (
            <table className={styles.logsTable}>
              <thead>
                <tr>
                  <th>{t("Timestamp")}</th>
                  <th>{t("Source")}</th>
                  <th>{t("Target Host")}</th>
                  <th>{t("Injected Fault Policy")}</th>
                  <th>{t("PoP")}</th>
                  <th>{t("Token Hint")}</th>
                  <th>{t("Ray ID")}</th>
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
                          {log.source === 'AGENT_API' ? t("AI Agent") : log.source === 'WEB_DASHBOARD' ? t("Web Dashboard") : t("Edge Gateway")}
                        </span>
                      </td>
                      <td className={styles.targetCol} title={log.targetUrl}>
                        {displayHost}
                      </td>
                      <td>
                        {renderFaultBadges(log, t)}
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
                        {log.tokenHint || '—'}
                      </td>
                      <td>
                        {log.rayId ? (
                          <button
                            type="button"
                            className={`${styles.rayIdBtn} ${copiedRayId === log.rayId ? styles.rayIdCopied : ''}`}
                            onClick={() => void handleCopyRayId(log.rayId!)}
                            title={`${t("Click to copy full Ray ID")}: ${log.rayId}`}
                            aria-label={`${t("Click to copy full Ray ID")}: ${log.rayId}`}
                          >
                            <span>
                              {log.rayId.includes('-') ? `${log.rayId.split('-')[0].slice(0, 10)}...` : `${log.rayId.slice(0, 10)}...`}
                            </span>
                            {copiedRayId === log.rayId ? <Check size={12} /> : <Copy size={11} style={{ opacity: 0.6 }} />}
                          </button>
                        ) : (
                          <span style={{ fontFamily: 'var(--font-mono)', fontSize: '11px', color: 'var(--text-secondary)' }}>—</span>
                        )}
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
