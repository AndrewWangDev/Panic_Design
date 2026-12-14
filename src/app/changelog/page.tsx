"use client";

import React from 'react';

const releases = [
  {
    version: "v2.3.0 - Bilingual Console (EN / 简体中文) & UI Polish",
    date: "December 15, 2026",
    changes: [
      { type: "Feature", text: "Added English and Simplified Chinese (EN / 简体中文) language switching in the navigation bar with automatic browser locale detection and localStorage persistence across core console workflows (Home, Dashboard, Audit Logs, Account Menu, World Map, Post-Mortem, Rolling Audit Feed, and Agent Skills modal)." },
      { type: "Feature", text: "Replaced the ASCII diagram on the API Documentation page with a responsive, accessible W1 → W2 → W3 experiment topology view." },
      { type: "Bugfix", text: "Aligned the Dashboard Rolling Audit Feed with 6-tier execution outcome telemetry (DROP_444, MUTATION:*, NO_FAULT_TRIGGERED, UPSTREAM_ERROR, PASSTHROUGH_UPSTREAM_ERROR) without attributing unexecuted drop/mutation policies to pure latency events, and completed missing Chinese translations for minted JWT badges, 444 modal notices, Post-Mortem drop counters, and Turnstile client errors." },
      { type: "Bugfix", text: "Refined the homepage metrics strip with symmetrical grid spacing, concise labels, and theme-aware info tooltips, improved navbar branding consistency and mobile layout spacing, and fixed long hostname wrapping in the Audit Logs Top Target Host KPI card." },
      { type: "Tooling", text: "Updated same-major dependencies across both repositories, including Next.js 16.5.1, @opennextjs/cloudflare 1.21.0, @modelcontextprotocol/server 2.5.0, Hono 4.13.27, jose 6.3.1, Vite 8.4.3, and Vitest 5.1.2." }
    ]
  },
  {
    version: "v2.2.1 - Dependency Security Update",
    date: "December 14, 2026",
    changes: [
      { type: "Security", text: "Updated the control plane and Gateway to Vite 8.3.8 and Rolldown 1.2.19 to address CVE-2026-140097 in the Vite development server." },
      { type: "Tooling", text: "Updated the Cloudflare Wrangler CLI to 4.173.1 in both repositories." }
    ]
  },
  {
    version: "v2.2.0 - Execution Outcome Telemetry, Remote MCP & Security Hardening",
    date: "December 8, 2026",
    changes: [
      { type: "Feature", text: "Launched the native Remote Streamable HTTP MCP endpoint (/api/mcp) exposing chaos token management, audit log queries, fault-matrix resources, and guided resilience experiment prompts." },
      { type: "Feature", text: "Migrated target-IP geolocation to bundled offline DB-IP City Lite shards served via Cloudflare Workers Assets for deterministic W3 coordinate resolution." },
      { type: "Feature", text: "Introduced the authoritative X-Chaos-Executed-Fault Gateway header and deterministic 6-tier execution outcome classification (DROP_444, MUTATION:*, latency, NO_FAULT_TRIGGERED, UPSTREAM_ERROR, PASSTHROUGH, PASSTHROUGH_UPSTREAM_ERROR)." },
      { type: "Feature", text: "Updated Audit Logs summaries and Dashboard Web RUN Post-Mortem metrics to report actual executed faults separately from total audit events and configured token policies." },
      { type: "Feature", text: "Replaced the Dashboard token mock view with a schema-accurate Token Payload Preview / Decoded JWT inspector, aligned latency distribution previews (Uniform, Normal, Spikes) with Gateway math, and clarified homepage metric disclosures." },
      { type: "Security", text: "Unified Cloudflare Turnstile verification across all GitHub sign-in entry points, moved Dashboard probe JWT transport to the X-Chaos-Token header, and enabled 180-day scheduled audit log retention cleanup." },
      { type: "Security", text: "Stripped upstream-supplied x-panic-* and X-Chaos-* diagnostic headers before emitting Gateway telemetry, enforced geographic and non-negative latency bounds on AIOps outputs, and isolated upstream fetch failures from Gateway-internal 500 errors." },
      { type: "Bugfix", text: "Hardened Type Poisoning across root primitives, arrays, and special JSON property names (such as __proto__), skipped Unexpected EOF on empty bodies, and fixed uppercase bracketed IPv6 host parsing." },
      { type: "Bugfix", text: "Fixed Turnstile challenge error/timeout/delayed-reset isolation, normalized TOKEN_MINTED audit latency semantics, and guaranteed one-time minted JWT delivery even when the draft form changes mid-flight." }
    ]
  },
  {
    version: "v2.1.0 - Agent Skills, Gateway Safeguards & Audit Updates",
    date: "November 19, 2026",
    changes: [
      { type: "Feature", text: "Published Agent Skill installation examples and made the guide available at /SKILL.md." },
      { type: "Feature", text: "Added audit and Dashboard views for empty HTTP 444 responses, policy passthrough, latency, jitter, simulated loss, and response mutation." },
      { type: "Security", text: "Added account-state checks to protected routes and quota handling after account deletion." },
      { type: "Security", text: "Added a second active-token check during Agent API issuance." },
      { type: "Security", text: "Added isolate-local revocation caching, case-insensitive bearer parsing, and Gateway CORS preflight handling." },
      { type: "Security", text: "Added credential redaction for audit URLs and example Wrangler configuration." },
      { type: "Bugfix", text: "Eliminated Windows Chromium native spin button steppers and subpixel scrollbar artifacts across AIOps What-If simulation and parameter inputs via global CSS reset and bespoke dark scrollbar styling." },
      { type: "Bugfix", text: "Added quota refunds when a Gateway probe fails." }
    ]
  },
  {
    version: "v2.0.0 - Agent API, Response Mutation & Gateway Security",
    date: "November 2026",
    changes: [
      { type: "Feature", text: "Added the Agent API for minting experiment tokens with a Developer API Key. The service stores a SHA-256 hash of the key." },
      { type: "Feature", text: "Added the D1-backed Audit Logs console for recorded Gateway events, Ray IDs, ingress PoP codes, and fault details." },
      { type: "Feature", text: "Added response mutation modes for supported responses: Unexpected EOF text truncation, Type Poisoning for JSON, and Empty Shell JSON replacement." },
      { type: "Feature", text: "Added a deterministic empty HTTP 444 response as an observable simulated loss signal." },
      { type: "Feature", text: "Supported dual-header edge ingress (X-Chaos-Token & Authorization: Bearer) with automated header scrubbing to prevent upstream credential leakage." },
      { type: "Security", text: "Separated web session authentication from Gateway token signing with a dedicated CHAOS_JWT_SECRET." },
      { type: "Security", text: "Added A and AAAA destination checks for private and other restricted addresses before forwarding." },
      { type: "Security", text: "Cleared Developer API Key credentials when an account is deleted." },
      { type: "Bugfix", text: "Resolved quota refund race conditions by migrating to atomic database decrement operators." },
      { type: "Bugfix", text: "Requested identity encoding for eligible response-mutation experiments and handled compressed upstream bodies." }
    ]
  },
  {
    version: "v1.4.0 - Privacy, Terms & Dashboard Updates",
    date: "June 6, 2026",
    changes: [
      { type: "Feature", text: "Published the hosted service Privacy Policy and Terms of Service." },
      { type: "Feature", text: "Added quota use and reset information to the account menu." },
      { type: "Feature", text: "Added a shared dialog for network errors, rate limits, and credential warnings." },
      { type: "Bugfix", text: "Fixed hydration mismatches in browser-dependent components." },
      { type: "Bugfix", text: "Updated RUN state handling and cleared stale instructions before repeat runs." }
    ]
  },
  {
    version: "v1.3.0 - Abuse Prevention & Quota Management",
    date: "June 4, 2026",
    changes: [
      { type: "Feature", text: "Added Cloudflare Turnstile to help limit automated abuse." },
      { type: "Feature", text: "Added hourly and daily quota limits for experiment token issuance." },
      { type: "Feature", text: "Established a strict concurrency cap for Active Tokens (Max 5 per account) and introduced granular Custom TTL validation for JWT expiration." },
      { type: "Bugfix", text: "Updated Turnstile retry handling after intermittent loading failures." },
      { type: "Bugfix", text: "Separated configuration generation from Gateway experiment quota handling." }
    ]
  },
  {
    version: "v1.2.0 - AI Configuration & Validation",
    date: "June 2, 2026",
    changes: [
      { type: "Feature", text: "Added Cloudflare Workers AI to propose experiment settings from natural-language instructions." },
      { type: "Feature", text: "Added checks for unsafe or unsupported AI requests." },
      { type: "Feature", text: "Added AI-generated comparisons for hypothetical experiment outcomes." },
      { type: "Bugfix", text: "Added response schema validation and checks for conflicting fault parameters." },
      { type: "Bugfix", text: "Updated AI AutoFill state handling when requests are interrupted." }
    ]
  },
  {
    version: "v1.1.0 - Topology View & LGPA",
    date: "May 31, 2026",
    changes: [
      { type: "Feature", text: "Added a TopoJSON map for viewing the modeled W1, W2, and W3 path." },
      { type: "Feature", text: "Added Latency-Guided Proximity Arbitration (LGPA) to model a candidate W2 from available coordinates and timing." },
      { type: "Feature", text: "Added terminal output and map animation driven by experiment settings." },
      { type: "Bugfix", text: "Improved label placement in the topology view." },
      { type: "Bugfix", text: "Updated telemetry parsing to display the reported ingress PoP location as W1." }
    ]
  },
  {
    version: "v1.0.0 - Control Plane & Gateway",
    date: "May 29, 2026",
    changes: [
      { type: "Feature", text: "Added signed JWTs and built the experiment Dashboard with lucide-react and d3-geo." },
      { type: "Feature", text: "Integrated Prisma for data access." },
      { type: "Feature", text: "Separated control-plane policy management from Gateway request execution." },
      { type: "Feature", text: "Added GitHub OAuth sign-in with NextAuth.js." },
      { type: "Feature", text: "Added HTTP status fault injection and L4-style degradation emulation on the request path." },
      { type: "Feature", text: "Moved the control plane to Cloudflare Workers using OpenNext." }
    ]
  }
];

export default function Changelog() {
  return (
    <div style={{ minHeight: '100vh', backgroundColor: 'var(--bg)', color: 'var(--text-primary)', fontFamily: 'Inter, sans-serif' }}>
      <div style={{ maxWidth: '800px', margin: '0 auto', padding: '64px 24px' }}>
        <div style={{ marginBottom: '64px' }}>
          <h1 style={{ fontSize: '2.5rem', fontWeight: 700, margin: '0 0 16px 0', letterSpacing: '-0.02em', color: 'var(--text-primary)' }}>About Panic Design</h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: '1.05rem', lineHeight: 1.6, margin: 0 }}>
            Changes to experiment execution, observability, and the Dashboard.
          </p>
        </div>

        <div style={{ position: 'relative', paddingLeft: '32px' }}>
          {/* Vertical Timeline Line */}
          <div style={{ position: 'absolute', top: '12px', bottom: '0', left: '7px', width: '2px', background: 'linear-gradient(to bottom, #333 0%, #333 90%, transparent 100%)' }} />

          {releases.map((release, index) => (
            <div key={index} style={{ position: 'relative', paddingBottom: index === releases.length - 1 ? '0' : '56px' }}>
              {/* Timeline Dot */}
              <div style={{ position: 'absolute', top: '8px', left: '-30px', width: '12px', height: '12px', borderRadius: '50%', background: '#000', border: '2px solid #fff', zIndex: 1 }} />
              
              <h2 style={{ fontSize: '1.4rem', fontWeight: 700, margin: '0 0 6px 0', color: 'var(--text-primary)', letterSpacing: '-0.01em' }}>
                {release.version}
              </h2>
              <div style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', marginBottom: '20px', fontFamily: 'monospace', letterSpacing: '0.05em' }}>
                {release.date}
              </div>
              
              <div style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.06)', borderRadius: '16px', padding: '24px 28px', transition: 'background 0.2s', cursor: 'default' }} onMouseOver={e => e.currentTarget.style.background = 'rgba(255,255,255,0.04)'} onMouseOut={e => e.currentTarget.style.background = 'rgba(255,255,255,0.02)'}>
                <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '16px' }}>
                  {release.changes.map((change, cIndex) => (
                    <li key={cIndex} style={{ display: 'flex', gap: '12px', lineHeight: 1.6 }}>
                      <span style={{ 
                        color: change.type === 'Feature' ? '#10b981' : '#f59e0b', 
                        fontWeight: 600, 
                        fontSize: '0.85rem',
                        marginTop: '2px',
                        whiteSpace: 'nowrap'
                      }}>
                        [{change.type}]
                      </span>
                      <span style={{ color: 'var(--text-primary)', fontSize: '0.95rem' }}>
                        {change.text}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
