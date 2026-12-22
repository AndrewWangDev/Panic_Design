"use client";

import React, { useState, useEffect, useRef } from 'react';
import { useSession } from 'next-auth/react';
import { useLanguage } from '@/components/LanguageProvider';
import { localizeText, type Translate } from '@/lib/i18n';
import styles from '@/app/dashboard/dashboard.module.css';

const FABRIC_TELEMETRY_MSGS = [
  "[EXAMPLE] Gateway audit events record the reported ingress PoP.",
  "[EXAMPLE] Correlate a run with the token ID and Ray ID.",
  "[EXAMPLE] A matched latency policy can add delay before forwarding.",
  "[EXAMPLE] An eligible loss hit returns an empty HTTP 444.",
  "[EXAMPLE] A scope mismatch can pass through without injection.",
  "[EXAMPLE] The Gateway checks experiment tokens before forwarding.",
  "[EXAMPLE] The topology view shows a modeled path.",
  "[EXAMPLE] AI What-if explores hypothetical experiment outcomes."
] as const;

interface FaultPolicy {
  fault: string;
  latency?: number;
  jitter?: number;
  packetLoss?: number;
  distribution?: string;
  mutilationStrategy?: string;
}

interface AuditLogItem {
  id: string;
  source: string;
  targetUrl: string;
  injectedFault: string;
  faultPolicy?: FaultPolicy;
  tokenHint?: string | null;
  edgeColo?: string | null;
  statusCode?: number | null;
  latencyMs?: number | null;
  rayId?: string | null;
  executedAt: string;
}

interface StreamLine {
  key: string;
  renderText: (t: Translate) => string;
  prefixColor?: string;
}

function formatTwoDigits(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function formatAuditTime(isoStr?: string): string {
  const d = isoStr ? new Date(isoStr) : new Date();
  if (isNaN(d.getTime())) return new Date().toTimeString().split(' ')[0];
  return `${formatTwoDigits(d.getHours())}:${formatTwoDigits(d.getMinutes())}:${formatTwoDigits(d.getSeconds())}`;
}

export function formatAuditItemToText(item: AuditLogItem): Omit<StreamLine, 'key'> {
  const timeStr = formatAuditTime(item.executedAt);
  const colo = item.edgeColo && item.edgeColo !== 'UNKNOWN' && item.edgeColo !== 'ANYCAST' && item.edgeColo !== 'GLOBAL-EDGE'
    ? item.edgeColo
    : (item.rayId && item.rayId.includes('-') ? item.rayId.split('-')[1]?.toUpperCase() : 'EDGE');

  const srcTag = item.source === 'AGENT_API' ? '[AGENT]' : item.source === 'WEB_DASHBOARD' ? '[WEB]' : '[EDGE]';

  let target = item.targetUrl || '';
  if (!target || target === 'target' || target === 'https://target') {
    target = 'jsonplaceholder.typicode.com';
  } else {
    try {
      if (target.startsWith('http://') || target.startsWith('https://')) {
        target = new URL(target).hostname;
      }
    } catch {}
  }

  const policy = item.faultPolicy;
  const outcome = policy?.fault || item.injectedFault;
  let describeFault: StreamLine['renderText'] = (t) => localizeText(t, outcome);
  let prefixColor = '#38bdf8';

  if (outcome === 'TOKEN_MINTED') {
    describeFault = (t) => t('Token Minted');
    prefixColor = '#10b981';
  } else if (outcome === 'TOKEN_REVOKED') {
    describeFault = (t) => t('Token Revoked');
    prefixColor = '#94a3b8';
  } else if (outcome === 'PASSTHROUGH' || outcome === 'FAIL_OPEN') {
    describeFault = (t) => t('Policy Passthrough (Fail-Open)');
    prefixColor = '#10b981';
  } else if (outcome === 'PASSTHROUGH_UPSTREAM_ERROR') {
    describeFault = (t) => t('Passthrough (Upstream Error)');
    prefixColor = '#94a3b8';
  } else if (outcome === 'UPSTREAM_ERROR') {
    describeFault = (t) => t('Upstream Error (502)');
    prefixColor = '#94a3b8';
  } else if (outcome === 'NO_FAULT_TRIGGERED') {
    describeFault = (t) => t('No Fault Triggered');
    prefixColor = '#10b981';
  } else if (outcome === 'DROP_444') {
    describeFault = (t) => t('Dropped (444)');
    prefixColor = '#f87171';
  } else if (outcome.startsWith('MUTATION:')) {
    const strategy = outcome.slice('MUTATION:'.length);
    const delayMs = item.latencyMs ?? 0;
    describeFault = (t) => {
      const parts: string[] = [];
      if (delayMs > 0) parts.push(t('+{latency}ms Latency', { latency: delayMs }));
      parts.push(`[${localizeText(t, strategy)}]`);
      return parts.join(' ');
    };
    prefixColor = '#f87171';
  } else if (outcome === '502') {
    describeFault = (t) => t('502 Bad Gateway');
    prefixColor = '#f87171';
  } else if (outcome === '504') {
    describeFault = (t) => t('504 Gateway Timeout');
    prefixColor = '#f87171';
  } else if (outcome === '429') {
    describeFault = (t) => t('429 Rate Limit');
    prefixColor = '#fbbf24';
  } else if (outcome === '444') {
    describeFault = (t) => t('HTTP 444 Loss Signal');
    prefixColor = '#f87171';
  } else if (outcome === 'latency') {
    const lat = item.latencyMs ?? policy?.latency ?? 0;
    describeFault = (t) => (typeof lat === 'number' && lat > 0
      ? t('+{latency}ms Latency', { latency: lat })
      : t('Normal Ingress'));
    prefixColor = '#06b6d4';
  }

  return {
    renderText: (t) => `[${timeStr}] ${srcTag} ${colo} ➔ ${describeFault(t)} | ${target}`,
    prefixColor
  };
}

export const RollingLogs = () => {
  const { t } = useLanguage();
  const { data: session, status } = useSession();
  const isLoggedIn = status === 'authenticated' && !!session?.user;
  const userWithCustomFields = session?.user as { id?: string; email?: string | null; name?: string | null; username?: string | null } | undefined;
  const sessionUserKey = isLoggedIn
    ? (userWithCustomFields?.id ?? userWithCustomFields?.email ?? userWithCustomFields?.name ?? 'authenticated')
    : null;
  const userName = userWithCustomFields?.name || userWithCustomFields?.username || 'Developer';

  // Stream state
  const [stream, setStream] = useState<StreamLine[]>([]);
  const knownLogIdsRef = useRef<Set<string>>(new Set());
  const pendingLogsRef = useRef<AuditLogItem[]>([]);
  const fabricIndexRef = useRef(0);
  const isInitialFetchRef = useRef(true);
  const userNameRef = useRef(userName);
  const activeFetchControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    userNameRef.current = userName;
  }, [userName]);

  // Initial populate and state reset keyed strictly on stable user identity (not session object reference)
  useEffect(() => {
    knownLogIdsRef.current = new Set();
    pendingLogsRef.current = [];
    isInitialFetchRef.current = true;
    activeFetchControllerRef.current?.abort();
    activeFetchControllerRef.current = null;

    let cancelled = false;
    const frameId = requestAnimationFrame(() => {
      if (cancelled) return;
      if (!isLoggedIn) {
        const initial = FABRIC_TELEMETRY_MSGS.slice(0, 5).map((text, i) => ({
          key: `guest-init-${i}`,
          renderText: (t: Translate) => t(text),
          prefixColor: '#10b981'
        }));
        setStream(initial);
        return;
      }

      const displayUser = userNameRef.current;
      const timestamp = formatAuditTime();
      setStream([
        { key: 'init-1', renderText: (t) => `[${timestamp}] [SYSTEM] ${t('Signed in as @{user}. Audit events refresh periodically.', { user: displayUser })}`, prefixColor: '#10b981' },
        { key: 'init-2', renderText: (t) => `[${timestamp}] [SYSTEM] ${t('Waiting for recorded audit events.')}`, prefixColor: '#06b6d4' }
      ]);
    });

    return () => {
      cancelled = true;
      cancelAnimationFrame(frameId);
    };
  }, [isLoggedIn, sessionUserKey]);

  // Authenticated real log poller with AbortController + in-flight deduplication
  useEffect(() => {
    if (!isLoggedIn || !sessionUserKey) return;

    let isMounted = true;
    let pollTimer: ReturnType<typeof setTimeout> | null = null;

    const scheduleNextPoll = () => {
      if (!isMounted) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      if (pollTimer !== null) clearTimeout(pollTimer);
      pollTimer = setTimeout(() => {
        pollTimer = null;
        void fetchAuditLogs();
      }, 4000);
    };

    const fetchAuditLogs = async () => {
      // Don't poll if document is hidden or a request is already in flight
      if (typeof document !== 'undefined' && document.hidden) return;
      if (activeFetchControllerRef.current) return;

      const controller = new AbortController();
      activeFetchControllerRef.current = controller;

      try {
        const res = await fetch('/api/audit/logs?limit=8', { signal: controller.signal });
        if (!res.ok) return;
        const data = await res.json() as { success: boolean; logs: AuditLogItem[] };
        if (!isMounted || controller.signal.aborted || !data.success || !Array.isArray(data.logs)) return;

        if (isInitialFetchRef.current) {
          isInitialFetchRef.current = false;
          // Mark all initially loaded logs as known so we don't replay them one by one
          knownLogIdsRef.current = new Set(data.logs.map(l => l.id));

          if (data.logs.length > 0) {
            // Render latest logs immediately on the screen
            const displayUser = userNameRef.current;
            const timestamp = formatAuditTime();
            const recentLines = data.logs.slice(0, 6).reverse().map(item => ({
              key: `init-real-${item.id}`,
              ...formatAuditItemToText(item),
            }));
            setStream([
              { key: 'init-0', renderText: (t) => `[${timestamp}] [SYSTEM] ${t('Signed in as @{user}. Audit events refresh periodically.', { user: displayUser })}`, prefixColor: '#10b981' },
              ...recentLines
            ]);
          }
          return;
        }

        // Subsequent polls: Queue only newly arrived logs
        const newItems: AuditLogItem[] = [];
        for (const log of data.logs) {
          if (!knownLogIdsRef.current.has(log.id)) {
            knownLogIdsRef.current.add(log.id);
            newItems.push(log);
          }
        }

        if (newItems.length > 0) {
          // Push newest to pending queue (oldest first to roll in chronologically)
          pendingLogsRef.current = [...pendingLogsRef.current, ...newItems.reverse()];
        }
      } catch (err) {
        const isAbort = typeof err === 'object' && err !== null && (err as { name?: unknown }).name === 'AbortError';
        if (!controller.signal.aborted && !isAbort) {
          console.warn('Telemetry fetch silent warning:', err);
        }
      } finally {
        if (activeFetchControllerRef.current === controller) {
          activeFetchControllerRef.current = null;
        }
        if (isMounted && !controller.signal.aborted) {
          scheduleNextPoll();
        }
      }
    };

    void fetchAuditLogs();

    const handleVisibilityChange = () => {
      if (document.hidden) {
        if (pollTimer !== null) {
          clearTimeout(pollTimer);
          pollTimer = null;
        }
      } else if (!activeFetchControllerRef.current) {
        void fetchAuditLogs();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      isMounted = false;
      if (pollTimer !== null) clearTimeout(pollTimer);
      activeFetchControllerRef.current?.abort();
      activeFetchControllerRef.current = null;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [isLoggedIn, sessionUserKey]);

  // Smooth rolling ticker loop (Runs for both Guest & Authenticated)
  useEffect(() => {
    const rollTimer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;

      setStream((prev) => {
        let nextLine: StreamLine;

        if (isLoggedIn) {
          // Check if there are real logs waiting in queue
          if (pendingLogsRef.current.length > 0) {
            const nextItem = pendingLogsRef.current.shift()!;
            nextLine = {
              key: `real-${nextItem.id}-${Date.now()}`,
              ...formatAuditItemToText(nextItem),
            };
          } else {
            // Heartbeat/fabric telemetry pulse to keep terminal alive
            const fabricMsg = FABRIC_TELEMETRY_MSGS[fabricIndexRef.current % FABRIC_TELEMETRY_MSGS.length];
            const timestamp = formatAuditTime();
            fabricIndexRef.current++;
            nextLine = {
              key: `fabric-${Date.now()}`,
              renderText: (t) => `[${timestamp}] ${t(fabricMsg)}`,
              prefixColor: '#64748b'
            };
          }
        } else {
          // Guest mode ticker
          const msg = FABRIC_TELEMETRY_MSGS[fabricIndexRef.current % FABRIC_TELEMETRY_MSGS.length];
          fabricIndexRef.current++;
          nextLine = {
            key: `guest-${Date.now()}`,
            renderText: (t) => t(msg),
            prefixColor: '#10b981'
          };
        }

        const nextStream = [...prev, nextLine];
        return nextStream.length > 11 ? nextStream.slice(nextStream.length - 11) : nextStream;
      });
    }, 3800);

    return () => clearInterval(rollTimer);
  }, [isLoggedIn]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column' }}>
      {stream.map((log) => {
        const text = log.renderText(t);
        const match = text.match(/^(\[.*?\])(.*)$/);
        if (!match) {
          return (
            <div key={log.key} className={styles.logLine}>
              {text}
            </div>
          );
        }
        return (
          <div key={log.key} className={styles.logLine}>
            <span className={styles.logPrefix} style={{ color: log.prefixColor || '#10b981' }}>
              {match[1]}
            </span>
            {match[2]}
          </div>
        );
      })}
    </div>
  );
};
