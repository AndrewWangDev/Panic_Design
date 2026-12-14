"use client";

import React from 'react';
import { useLanguage } from '@/components/LanguageProvider';
import { CHANGELOG_CONTENT } from '@/lib/i18n/changelog';

export default function Changelog() {
  const { language } = useLanguage();
  const content = CHANGELOG_CONTENT[language];

  return (
    <div style={{ minHeight: '100vh', backgroundColor: 'var(--bg)', color: 'var(--text-primary)', fontFamily: 'Inter, sans-serif' }}>
      <div style={{ maxWidth: '800px', margin: '0 auto', padding: '64px 24px' }}>
        <div style={{ marginBottom: '64px' }}>
          <h1 style={{ fontSize: '2.5rem', fontWeight: 700, margin: '0 0 16px 0', letterSpacing: '-0.02em', color: 'var(--text-primary)' }}>
            {content.title}
          </h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: '1.05rem', lineHeight: 1.6, margin: 0 }}>
            {content.subtitle}
          </p>
        </div>

        <div style={{ position: 'relative', paddingLeft: '32px' }}>
          {/* Vertical Timeline Line */}
          <div style={{ position: 'absolute', top: '12px', bottom: '0', left: '7px', width: '2px', background: 'linear-gradient(to bottom, #333 0%, #333 90%, transparent 100%)' }} />

          {content.releases.map((release, index) => (
            <div key={release.version} style={{ position: 'relative', paddingBottom: index === content.releases.length - 1 ? '0' : '56px' }}>
              {/* Timeline Dot */}
              <div style={{ position: 'absolute', top: '8px', left: '-30px', width: '12px', height: '12px', borderRadius: '50%', background: '#000', border: '2px solid #fff', zIndex: 1 }} />

              <h2 style={{ fontSize: '1.4rem', fontWeight: 700, margin: '0 0 6px 0', color: 'var(--text-primary)', letterSpacing: '-0.01em' }}>
                {release.version}
              </h2>
              <div style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', marginBottom: '20px', fontFamily: 'monospace', letterSpacing: '0.05em' }}>
                {release.date}
              </div>

              <div
                style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.06)', borderRadius: '16px', padding: '24px 28px', transition: 'background 0.2s', cursor: 'default' }}
                onMouseOver={e => e.currentTarget.style.background = 'rgba(255,255,255,0.04)'}
                onMouseOut={e => e.currentTarget.style.background = 'rgba(255,255,255,0.02)'}
              >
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
                        [{content.typeLabels[change.type]}]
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
