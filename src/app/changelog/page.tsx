"use client";

import { ArrowUpRight } from 'lucide-react';
import { useLanguage } from '@/components/LanguageProvider';
import { CHANGELOG_CONTENT, CHANGELOG_ISSUES_URL, CHANGELOG_SOURCE_URL } from '@/lib/i18n/changelog';
import styles from './changelog.module.css';

export default function Changelog() {
  const { language } = useLanguage();
  const content = CHANGELOG_CONTENT[language];

  return (
    <div className={styles.page}>
      <header className={styles.pageHeader}>
        <h1>{content.title}</h1>
      </header>

      {content.releases.map((release, index) => {
        const latest = index === 0;
        const badge = latest ? 'Release' : release.version.startsWith('v1.') ? 'Beta' : null;
        const headingId = `${release.version}-title`;

        return (
          <section key={release.version} id={release.version} aria-labelledby={headingId} className={styles.release}>
            <div className={styles.metadata}>
              <div className={styles.versionRow}>
                <a href={`#${release.version}`} className={styles.version} aria-label={`${release.version} · ${release.title}`}>
                  {release.version}
                </a>
                {badge && (
                  <span lang="en" className={latest ? styles.releaseBadge : styles.betaBadge}>{badge}</span>
                )}
              </div>
              <div className={styles.date}>{release.date}</div>
            </div>
            <div className={styles.details}>
              <div className={styles.releaseHeader}>
                <h2 id={headingId}>{release.title}</h2>
                {latest && (
                  <div className={styles.releaseActions}>
                    <a
                      className={styles.sourceLink}
                      href={CHANGELOG_SOURCE_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {content.viewSource}
                      <ArrowUpRight size={13} aria-hidden="true" />
                    </a>
                    <a
                      className={styles.sourceLink}
                      href={CHANGELOG_ISSUES_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {content.reportIssue}
                      <ArrowUpRight size={13} aria-hidden="true" />
                    </a>
                  </div>
                )}
              </div>
              <ul className={styles.changes}>
                {release.changes.map((change) => (
                  <li key={change.text}>
                    {change.type === 'Security' && (
                      <span className={styles.security}>{content.typeLabels.Security}</span>
                    )}
                    <span>{change.text}</span>
                    {change.reference && (
                      <>{' '}<a className={styles.reference} href={change.reference.href}>{change.reference.label}</a></>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          </section>
        );
      })}
    </div>
  );
}
