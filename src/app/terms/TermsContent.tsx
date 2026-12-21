"use client";

import React from 'react';
import Link from 'next/link';
import { ArrowLeft, FileText } from 'lucide-react';
import { useLanguage } from '@/components/LanguageProvider';

const inlineLinkStyle: React.CSSProperties = {
  color: 'var(--text-primary)',
  textDecoration: 'underline',
  textUnderlineOffset: '3px',
  fontWeight: 500,
};

export default function TermsContent() {
  const { language } = useLanguage();
  const isZh = language === 'zh-CN';

  return (
    <div style={{ minHeight: '100vh', backgroundColor: 'var(--bg)', color: 'var(--text-primary)', fontFamily: 'Inter, sans-serif' }}>
      <div style={{ maxWidth: '800px', margin: '0 auto', padding: 'clamp(32px, 6vw, 64px) clamp(16px, 4vw, 24px)' }}>
        <Link href="/" className="back-link">
          <ArrowLeft size={16} /> {isZh ? '返回首页' : 'Back to Home'}
        </Link>

        <div style={{ display: 'flex', alignItems: 'center', gap: '16px', marginBottom: '32px' }}>
          <div style={{ padding: '12px', background: 'var(--surface)', borderRadius: '12px', border: '1px solid var(--surface-border)', flexShrink: 0 }}>
            <FileText size={32} color="currentColor" />
          </div>
          <h1 style={{ fontSize: 'clamp(1.75rem, 5vw, 2.5rem)', fontWeight: 700, margin: 0, letterSpacing: '-0.02em' }}>
            {isZh ? '服务条款' : 'Terms of Service'}
          </h1>
        </div>

        <p style={{ color: 'var(--text-secondary)', marginBottom: '48px' }}>
          {isZh ? '最后修订：2026 年 12 月' : 'Last revised: December 2026'}
        </p>

        {isZh ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '32px', lineHeight: 1.7 }}>
            <section>
              <h2 style={{ fontSize: '1.5rem', fontWeight: 600, marginBottom: '16px', color: 'var(--text-primary)' }}>1. 条款接受</h2>
              <p style={{ color: 'var(--text-primary)' }}>使用托管的 Panic Design 服务即表示你同意本服务条款。</p>
            </section>

            <section>
              <h2 style={{ fontSize: '1.5rem', fontWeight: 600, marginBottom: '16px', color: 'var(--text-primary)' }}>2. 经授权的实验</h2>
              <p style={{ color: 'var(--text-primary)' }}>Panic Design 提供用于可控 HTTP 韧性实验的网关服务。</p>
              <p style={{ color: 'var(--text-primary)', marginTop: '12px' }}>
                你仅可针对自己拥有、或已获得所有者明确书面测试许可的系统路由实验流量并注入故障。请将每次实验严格控制在授权范围内。
              </p>
              <ul style={{ color: 'var(--text-primary)', paddingLeft: '24px', marginTop: '12px' }}>
                <li style={{ marginBottom: '8px' }}>
                  <strong>禁止用途：</strong>不得将本服务用于拒绝服务攻击、网络钓鱼、欺诈、未授权访问或其他滥用行为。
                </li>
                <li style={{ marginBottom: '8px' }}>
                  <strong>违规处置：</strong>如发现滥用行为，我们可能会限制或暂停访问权限。有关本服务如何处理实验记录，请参阅{' '}
                  <Link href="/privacy" style={inlineLinkStyle}>
                    隐私政策
                  </Link>
                  。
                </li>
              </ul>
            </section>

            <section>
              <h2 style={{ fontSize: '1.5rem', fontWeight: 600, marginBottom: '16px', color: 'var(--text-primary)' }}>3. 账户限制与合理使用</h2>
              <p style={{ color: 'var(--text-primary)' }}>为保护边缘计算配额并防止代理滥用：</p>
              <ul style={{ color: 'var(--text-primary)', paddingLeft: '24px', marginTop: '12px' }}>
                <li style={{ marginBottom: '8px' }}>
                  <strong>账户限制：</strong>不得使用多个账户绕过速率限制。
                </li>
                <li style={{ marginBottom: '8px' }}>
                  <strong>账户与令牌转让：</strong>不得向第三方出售、出租、出借或转让你的账户或实验 JWT。
                </li>
              </ul>
            </section>

            <section>
              <h2 style={{ fontSize: '1.5rem', fontWeight: 600, marginBottom: '16px', color: 'var(--text-primary)' }}>4. 服务可用性</h2>
              <p style={{ color: 'var(--text-primary)' }}>
                实验结果受网关、网络状况及目标服务共同影响。拓扑图与 AI 假设推演输出均为建模场景；评估实际运行表现时，请以实测响应和审计记录为准。
              </p>
              <p style={{ color: 'var(--text-primary)', marginTop: '12px' }}>
                Panic Design 按“现状”（&quot;AS IS&quot;）和“可用性”（&quot;AS AVAILABLE&quot;）基础提供。
              </p>
            </section>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '32px', lineHeight: 1.7 }}>
            <section>
              <h2 style={{ fontSize: '1.5rem', fontWeight: 600, marginBottom: '16px', color: 'var(--text-primary)' }}>1. Acceptance of Terms</h2>
              <p style={{ color: 'var(--text-primary)' }}>By using the hosted Panic Design service, you agree to these Terms of Service.</p>
            </section>

            <section>
              <h2 style={{ fontSize: '1.5rem', fontWeight: 600, marginBottom: '16px', color: 'var(--text-primary)' }}>2. Authorized experiments</h2>
              <p style={{ color: 'var(--text-primary)' }}>Panic Design provides a Gateway for controlled HTTP resilience experiments.</p>
              <p style={{ color: 'var(--text-primary)', marginTop: '12px' }}>You may route experiment traffic and inject faults only against systems you own or have explicit written permission from the owner to test. Keep each experiment within the authorized scope.</p>
              <ul style={{ color: 'var(--text-primary)', paddingLeft: '24px', marginTop: '12px' }}>
                <li style={{ marginBottom: '8px' }}><strong>Prohibited use.</strong> Do not use the service for denial-of-service attacks, phishing, fraud, unauthorized access, or other abusive activity.</li>
                <li style={{ marginBottom: '8px' }}><strong>Enforcement.</strong> We may restrict or suspend access in response to misuse. See the <Link href="/privacy" style={inlineLinkStyle}>Privacy Policy</Link> for how the service handles experiment records.</li>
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
              <p style={{ color: 'var(--text-primary)', marginTop: '12px' }}>Panic Design is provided on an &quot;AS IS&quot; and &quot;AS AVAILABLE&quot; basis.</p>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
