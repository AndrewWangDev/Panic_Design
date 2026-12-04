import type { Metadata } from 'next';
import React from 'react';
import Link from 'next/link';
import { ArrowLeft, FileText } from 'lucide-react';

export const metadata: Metadata = {
  title: "Terms of Service",
  description: "Terms of Service for panic.design",
  robots: {
    index: false,
    follow: true,
    googleBot: {
      index: false,
      follow: true,
    },
  },
};

export default function TermsOfService() {
  return (
    <div style={{ minHeight: '100vh', backgroundColor: 'var(--bg)', color: 'var(--text-primary)', fontFamily: 'Inter, sans-serif' }}>
      <div style={{ maxWidth: '800px', margin: '0 auto', padding: '64px 24px' }}>
        <Link href="/" className="back-link">
          <ArrowLeft size={16} /> Back to Home
        </Link>
        
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px', marginBottom: '32px' }}>
          <div style={{ padding: '12px', background: 'rgba(255, 255, 255, 0.05)', borderRadius: '12px', border: '1px solid rgba(255, 255, 255, 0.1)' }}>
            <FileText size={32} color="#fff" />
          </div>
          <h1 style={{ fontSize: '2.5rem', fontWeight: 700, margin: 0, letterSpacing: '-0.02em' }}>Terms of Service</h1>
        </div>
        
        <p style={{ color: 'var(--text-secondary)', marginBottom: '48px' }}>Last revised: December 2026</p>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '32px', lineHeight: 1.7 }}>
          <section>
            <h2 style={{ fontSize: '1.5rem', fontWeight: 600, marginBottom: '16px', color: 'var(--text-primary)' }}>1. Acceptance of Terms</h2>
            <p style={{ color: 'var(--text-primary)' }}>By using the hosted panic.design service, you agree to these Terms of Service.</p>
          </section>

          <section>
            <h2 style={{ fontSize: '1.5rem', fontWeight: 600, marginBottom: '16px', color: 'var(--text-primary)' }}>2. Authorized experiments</h2>
            <p style={{ color: 'var(--text-primary)' }}>panic.design provides a Gateway for controlled HTTP resilience experiments.</p>
            <p style={{ color: 'var(--text-primary)', marginTop: '12px' }}>You may route experiment traffic and inject faults only against systems you own or have explicit written permission from the owner to test. Keep each experiment within the authorized scope.</p>
            <ul style={{ color: 'var(--text-primary)', paddingLeft: '24px', marginTop: '12px' }}>
              <li style={{ marginBottom: '8px' }}><strong>Prohibited use.</strong> Do not use the service for denial-of-service attacks, phishing, fraud, unauthorized access, or other abusive activity.</li>
              <li style={{ marginBottom: '8px' }}><strong>Enforcement.</strong> We may restrict or suspend access in response to misuse. See the <Link href="/privacy" style={{ color: 'var(--text-secondary)' }}>Privacy Policy</Link> for how the service handles experiment records.</li>
            </ul>
          </section>

          <section>
            <h2 style={{ fontSize: '1.5rem', fontWeight: 600, marginBottom: '16px', color: 'var(--text-primary)' }}>3. Account Restrictions & Fair Use</h2>
            <p style={{ color: 'var(--text-primary)' }}>To protect our edge compute quotas and prevent proxy abuse:</p>
            <ul style={{ color: 'var(--text-primary)', paddingLeft: '24px', marginTop: '12px' }}>
              <li style={{ marginBottom: '8px' }}><strong>Account limits.</strong> Do not use multiple accounts to bypass rate limits.</li>
              <li style={{ marginBottom: '8px' }}><strong>Account and token transfers.</strong> Do not sell, rent, lend, or transfer your account or experiment JWTs to third parties.</li>
            </ul>
          </section>

          <section>
            <h2 style={{ fontSize: '1.5rem', fontWeight: 600, marginBottom: '16px', color: 'var(--text-primary)' }}>4. Service availability</h2>
            <p style={{ color: 'var(--text-primary)' }}>Experiment results depend on the Gateway, network conditions, and the target service. Maps and AI What-if outputs model scenarios. Use measured responses and audit records when assessing live runs.</p>
            <p style={{ color: 'var(--text-primary)', marginTop: '12px' }}>panic.design is provided on an &quot;AS IS&quot; and &quot;AS AVAILABLE&quot; basis.</p>
          </section>
        </div>
      </div>
    </div>
  );
}
