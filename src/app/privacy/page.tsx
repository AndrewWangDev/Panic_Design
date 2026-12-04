import type { Metadata } from 'next';
import React from 'react';
import Link from 'next/link';
import { ArrowLeft, Shield } from 'lucide-react';

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: "Privacy Policy for panic.design",
  robots: {
    index: false,
    follow: true,
    googleBot: {
      index: false,
      follow: true,
    },
  },
};

export default function PrivacyPolicy() {
  return (
    <div style={{ minHeight: '100vh', backgroundColor: 'var(--bg)', color: 'var(--text-primary)', fontFamily: 'Inter, sans-serif' }}>
      <div style={{ maxWidth: '800px', margin: '0 auto', padding: '64px 24px' }}>
        <Link href="/" className="back-link">
          <ArrowLeft size={16} /> Back to Home
        </Link>
        
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px', marginBottom: '32px' }}>
          <div style={{ padding: '12px', background: 'rgba(255, 255, 255, 0.05)', borderRadius: '12px', border: '1px solid rgba(255, 255, 255, 0.1)' }}>
            <Shield size={32} color="#fff" />
          </div>
          <h1 style={{ fontSize: '2.5rem', fontWeight: 700, margin: 0, letterSpacing: '-0.02em' }}>Privacy Policy</h1>
        </div>
        
        <p style={{ color: 'var(--text-secondary)', marginBottom: '48px' }}>Last revised: December 2026</p>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '32px', lineHeight: 1.7 }}>
          <section>
            <p style={{ color: 'var(--text-primary)' }}>This policy describes how the hosted panic.design service processes account information, experiment traffic, and data used by its optional AI features.</p>
          </section>

          <section>
            <h2 style={{ fontSize: '1.5rem', fontWeight: 600, marginBottom: '16px', color: 'var(--text-primary)' }}>1. Account and service data</h2>
            <ul style={{ color: 'var(--text-primary)', paddingLeft: '24px', marginTop: '12px' }}>
              <li style={{ marginBottom: '8px' }}><strong>Sign-in:</strong> GitHub OAuth supplies account details such as your GitHub ID, username, email address, and avatar for authentication and account management. Session and verification cookies support sign-in and bot checks.</li>
              <li style={{ marginBottom: '8px' }}><strong>Abuse prevention:</strong> We use request metadata, which can include IP addresses and request rates, to verify access and apply rate limits. Cloudflare Turnstile processes browser and network signals. See the <a href="https://www.cloudflare.com/en-gb/turnstile-privacy-policy/" target="_blank" rel="noopener noreferrer" style={{ color: 'var(--text-secondary)' }}>Turnstile Privacy Policy</a>.</li>
              <li style={{ marginBottom: '8px' }}><strong>Experiment records:</strong> We store token and quota records to manage access. Audit events can include an internal account ID, target URL, token ID or hint, Ray ID, edge location, execution time, fault, HTTP status, and timing. Avoid placing credentials or personal information in URLs.</li>
            </ul>
          </section>

          <section>
            <h2 style={{ fontSize: '1.5rem', fontWeight: 600, marginBottom: '16px', color: 'var(--text-primary)' }}>2. Experiment traffic and AI features</h2>
            <p style={{ color: 'var(--text-primary)' }}>When an experiment forwards a request, the authorized target receives the request path, forwarded headers, and any request body sent upstream. The Gateway strips Panic Design credentials used for the experiment. Cloudflare may include or rewrite network headers, including IP-related headers, depending on how the target is hosted. The Gateway uses Cloudflare request metadata internally for policy matching and telemetry.</p>
            <p style={{ color: 'var(--text-primary)', marginTop: '12px' }}>When you use AI AutoFill or AI What-if, Cloudflare Workers AI processes your instruction along with the current form state for AutoFill or baseline experiment telemetry for What-if. Keep credentials and sensitive information out of prompts and experiment inputs. See <a href="https://developers.cloudflare.com/workers-ai/platform/data-usage/" target="_blank" rel="noopener noreferrer" style={{ color: 'var(--text-secondary)' }}>Cloudflare Workers AI data usage</a>.</p>
          </section>

          <section>
            <h2 style={{ fontSize: '1.5rem', fontWeight: 600, marginBottom: '16px', color: 'var(--text-primary)' }}>3. Retention and account deletion</h2>
            <p style={{ color: 'var(--text-primary)' }}>The Gateway targets <strong>180 days</strong> for experiment audit log retention. Scheduled cleanup processes expired records in batches, so records can remain longer while a backlog is processed. Records with unparseable timestamps are preserved by the scheduled job.</p>
            <p style={{ color: 'var(--text-primary)', marginTop: '12px' }}>Deleting your account removes or replaces the GitHub profile fields in the active account record, revokes the Developer API Key, and marks active experiment tokens as revoked. Gateway requests are checked against revocation state with bounded caching. The account record retains its internal ID. Existing audit records remain linked to that ID and follow the audit retention process.</p>
          </section>

          <section>
            <h2 style={{ fontSize: '1.5rem', fontWeight: 600, marginBottom: '16px', color: 'var(--text-primary)' }}>4. Privacy questions and requests</h2>
            <p style={{ color: 'var(--text-primary)' }}>Use <strong>Delete Account</strong> in your account menu to request account deletion in the service. For other privacy questions or requests, including access, correction, or deletion under applicable law, contact <a href="mailto:me@andrewwangdev.com" style={{ color: 'var(--text-secondary)' }}>me@andrewwangdev.com</a>. Keep API keys, JWTs, and experiment payloads out of your message.</p>
          </section>
        </div>
      </div>
    </div>
  );
}
