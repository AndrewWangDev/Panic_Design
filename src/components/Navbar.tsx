"use client";

import { useLanguage } from '@/components/LanguageProvider';
import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Menu, Moon, Sun, X } from 'lucide-react';
import { useSession } from 'next-auth/react';
import styles from './Navbar.module.css';
import UserDropdown from './UserDropdown';
import { useTurnstileAuth } from './TurnstileAuthProvider';
import { localizeText } from '@/lib/i18n';

export default function Navbar() {
  const { language, setLanguage, t } = useLanguage();
  const { data: session, status } = useSession();
  const pathname = usePathname();
  const [isDark, setIsDark] = useState(true);
  const [openMenuPathname, setOpenMenuPathname] = useState<string | null>(null);
  const isMobileMenuOpen = openMenuPathname === pathname;
  const [authError, setAuthError] = useState<string | null>(null);
  const navRef = useRef<HTMLElement>(null);
  const isLoggedIn = !!session; 

  useEffect(() => {
    const isLight = document.documentElement.getAttribute('data-theme') === 'light';
    if (isLight) {
      requestAnimationFrame(() => setIsDark(false));
    }
  }, []);

  useEffect(() => {
    if (!isMobileMenuOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenMenuPathname(null);
      }
    };
    const handleClickOutside = (event: MouseEvent) => {
      if (navRef.current && !navRef.current.contains(event.target as Node)) {
        setOpenMenuPathname(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isMobileMenuOpen]);

  const toggleTheme = () => {
    const newTheme = !isDark;
    setIsDark(newTheme);
    document.documentElement.setAttribute('data-theme', newTheme ? 'dark' : 'light');
    localStorage.setItem('theme', newTheme ? 'dark' : 'light');
  };

  const { signInWithTurnstile, isSigningIn } = useTurnstileAuth();

  const handleLogin = async () => {
    setAuthError(null);
    const res = await signInWithTurnstile('/dashboard');
    if (!res.ok) {
      setAuthError(
        res.error
          ? localizeText(t, res.error)
          : t("Security verification could not complete, so GitHub sign-in did not start. Please try again.")
      );
    }
  };

  return (
    <>
      <nav className={styles.navbar} ref={navRef}>
        <div className={styles.container}>
          <div className={styles.left}>
            <button
              type="button"
              className={`${styles.iconBtn} ${styles.mobileMenuBtn}`}
              onClick={() => setOpenMenuPathname((prev) => (prev === pathname ? null : pathname))}
              aria-label={t("Toggle Menu")}
              aria-expanded={isMobileMenuOpen}
              aria-controls="mobile-nav-drawer"
            >
              {isMobileMenuOpen ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}
            </button>
            <Link href="/" className={styles.logo} onClick={() => setOpenMenuPathname(null)}>
              <span className="glow-text">Panic</span> Design
            </Link>
            <div id="mobile-nav-drawer" className={`${styles.links} ${isMobileMenuOpen ? styles.mobileOpen : ''}`}>
              <Link href="/dashboard" className={`${styles.link} ${pathname === '/dashboard' ? styles.active : ''}`} onClick={() => setOpenMenuPathname(null)}>{t("Dashboard")}</Link>
              <Link href="/logs" className={`${styles.link} ${pathname === '/logs' ? styles.active : ''}`} onClick={() => setOpenMenuPathname(null)}>{t("Logs")}</Link>
              <Link href="/docs" className={`${styles.link} ${pathname === '/docs' ? styles.active : ''}`} onClick={() => setOpenMenuPathname(null)}>{t("Docs")}</Link>
              <Link href="/changelog" className={`${styles.link} ${pathname === '/changelog' ? styles.active : ''}`} onClick={() => setOpenMenuPathname(null)}>{t("Changelog")}</Link>
            </div>
          </div>
          
          <div className={styles.right}>
            <button type="button" className={styles.iconBtn} aria-label={t("Toggle Theme")} onClick={toggleTheme}>
              {isDark ? <Sun size={20} aria-hidden="true" /> : <Moon size={20} aria-hidden="true" />}
            </button>
            <button
              type="button"
              className={`${styles.iconBtn} ${styles.languageBtn}`}
              aria-label={language === 'zh-CN' ? '切换到英文' : 'Switch to Chinese'}
              onClick={() => setLanguage(language === 'zh-CN' ? 'en' : 'zh-CN')}
            >
              <span lang="zh-CN" className={language === 'zh-CN' ? styles.currentLanguage : undefined}>中</span>
              <span aria-hidden="true">/</span>
              <span lang="en" className={language === 'en' ? styles.currentLanguage : undefined}>EN</span>
            </button>

            {status === 'loading' ? (
              <div className={styles.avatarSkeleton} />
            ) : isLoggedIn && session?.user ? (
              <UserDropdown user={{
                name: ((session.user as Record<string, unknown>).username as string) || session.user.name || t("User"),
                email: session.user.email || "",
                avatarUrl: ((session.user as Record<string, unknown>).avatarUrl as string) || session.user.image || "",
                tokens: 0,
                usage: 0
              }} />
            ) : (
              <button type="button" className={`btn-secondary ${styles.authBtn}`} onClick={handleLogin} disabled={isSigningIn}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 22v-4a4.8 4.8 0 0 0-1-3.2c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4"/><path d="M9 18c-4.51 2-5-2-7-2"/></svg>
                <span>{isSigningIn ? t("Verifying...") : t("Sign in")}</span>
              </button>
            )}
          </div>
        </div>
      </nav>
      {authError && (
        <div className={styles.authErrorBanner} role="alert">
          <div className={styles.authErrorInner}>
            <span>{authError}</span>
            <button
              type="button"
              className={styles.authErrorDismiss}
              onClick={() => setAuthError(null)}
              aria-label={t("Dismiss")}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </>
  );
}
