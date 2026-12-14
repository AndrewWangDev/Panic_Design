"use client";

import { LocalizedText, useLanguage } from '@/components/LanguageProvider';
import React, { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import { Key, Activity, BookOpen, Bug, LogOut, ShieldAlert, UserX, Terminal, Copy, Check } from 'lucide-react';
import { signOut } from 'next-auth/react';
import styles from './UserDropdown.module.css';

interface UserDropdownProps {
  user: {
    name: string;
    email: string;
    avatarUrl: string;
    tokens: number;
    usage: number;
  }
}

interface UserStatsData {
  tokens: number;
  dailyUsage: number;
  dailyLimit: number;
  hourlyUsage: number;
  hourlyLimit: number;
  nextHourReset: string;
  nextDayReset: string;
}

export default function UserDropdown({ user }: UserDropdownProps) {
  const { language, t } = useLanguage();
  const [isOpen, setIsOpen] = useState(false);
  const [stats, setStats] = useState({ 
    tokens: user.tokens, 
    dailyUsage: 0, 
    dailyLimit: 100,
    hourlyUsage: 0,
    hourlyLimit: 30,
    nextHourReset: '',
    nextDayReset: ''
  });
  const [isRevoking, setIsRevoking] = useState(false);
  const [showRevokeModal, setShowRevokeModal] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  
  // Developer API Key Modal states
  const [showApiKeyModal, setShowApiKeyModal] = useState(false);
  const [apiKeyInfo, setApiKeyInfo] = useState<{ hasKey: boolean; prefix: string | null; createdAt: string | null }>({
    hasKey: false,
    prefix: null,
    createdAt: null
  });
  const [newlyCreatedKey, setNewlyCreatedKey] = useState<string | null>(null);
  const [isKeyLoading, setIsKeyLoading] = useState(false);
  const [hasCopiedKey, setHasCopiedKey] = useState(false);

  const dropdownRef = useRef<HTMLDivElement>(null);

  const fetchApiKeyInfo = async () => {
    try {
      const res = await fetch('/api/user/api-key');
      if (res.ok) {
        const data = await res.json();
        setApiKeyInfo(data);
      }
    } catch (e) {
      console.error('Failed to fetch API key info:', e);
    }
  };

  const handleOpenApiKeyModal = () => {
    setIsOpen(false);
    setShowApiKeyModal(true);
    setNewlyCreatedKey(null);
    setHasCopiedKey(false);
    fetchApiKeyInfo();
  };

  const handleGenerateApiKey = async () => {
    setIsKeyLoading(true);
    try {
      const res = await fetch('/api/user/api-key', { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        setNewlyCreatedKey(data.apiKey);
        setApiKeyInfo({
          hasKey: true,
          prefix: data.prefix,
          createdAt: data.createdAt
        });
      } else {
        alert(t("Failed to generate API Key."));
      }
    } catch (e) {
      console.error(e);
      alert(t("Error generating API key."));
    }
    setIsKeyLoading(false);
  };

  const handleRevokeApiKey = async () => {
    if (!confirm(t("Revoke this Developer API Key? Agents and scripts will need a valid key for future control-plane requests. Existing experiment tokens have their own revocation controls."))) {
      return;
    }
    setIsKeyLoading(true);
    try {
      const res = await fetch('/api/user/api-key', { method: 'DELETE' });
      if (res.ok) {
        setApiKeyInfo({ hasKey: false, prefix: null, createdAt: null });
        setNewlyCreatedKey(null);
      } else {
        alert(t("Failed to revoke API Key."));
      }
    } catch (e) {
      console.error(e);
      alert(t("Error revoking API key."));
    }
    setIsKeyLoading(false);
  };

  const handleCopyKey = () => {
    if (!newlyCreatedKey) return;
    navigator.clipboard.writeText(newlyCreatedKey);
    setHasCopiedKey(true);
    setTimeout(() => setHasCopiedKey(false), 2000);
  };

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
        setShowApiKeyModal(false);
        setShowRevokeModal(false);
        setShowDeleteModal(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  useEffect(() => {
    if (isOpen) {
      fetch('/api/user/stats')
        .then(res => res.ok ? (res.json() as Promise<UserStatsData>) : null)
        .then((data: UserStatsData | null) => {
          if (data) setStats({ 
            tokens: data.tokens, 
            dailyUsage: data.dailyUsage, 
            dailyLimit: data.dailyLimit,
            hourlyUsage: data.hourlyUsage,
            hourlyLimit: data.hourlyLimit,
            nextHourReset: data.nextHourReset,
            nextDayReset: data.nextDayReset
          });
          return fetch('/api/user/api-key');
        })
        .then(res => res && res.ok ? res.json() : null)
        .then(keyData => {
          if (keyData) setApiKeyInfo(keyData);
        })
        .catch(console.error);
    }
  }, [isOpen]);

  const handleRevokeAllClick = () => {
    setShowRevokeModal(true);
    setIsOpen(false);
  };

  const executeRevokeAll = async () => {
    setIsRevoking(true);
    try {
      const res = await fetch('/api/user/revoke-all', { method: 'POST' });
      if (res.ok) {
        setStats(s => ({ ...s, tokens: 0 }));
        if (window.location.pathname === '/dashboard') {
          window.location.reload();
        }
      } else {
        alert(t("Failed to revoke tokens."));
      }
    } catch (e) {
      console.error(e);
      alert(t("Error revoking tokens."));
    }
    setIsRevoking(false);
    setShowRevokeModal(false);
  };

  const handleDeleteClick = () => {
    setShowDeleteModal(true);
    setIsOpen(false);
  };

  const executeDeleteAccount = async () => {
    setIsDeleting(true);
    try {
      const res = await fetch('/api/user/delete', { method: 'POST' });
      if (res.ok) {
        // Force a hard replacement navigation to purge Next.js App Router cache and session state without backward history.
        window.location.replace('/');
      } else {
        alert(t("Failed to delete account."));
      }
    } catch (e) {
      console.error(e);
      alert(t("Error deleting account."));
    }
    setIsDeleting(false);
    setShowDeleteModal(false);
  };

  const hourlyPercent = Math.min((stats.hourlyUsage / Math.max(stats.hourlyLimit, 1)) * 100, 100);
  const dailyPercent = Math.min((stats.dailyUsage / Math.max(stats.dailyLimit, 1)) * 100, 100);

  return (
    <div className={styles.dropdownContainer} ref={dropdownRef}>
      <button 
        className={styles.avatarBtn} 
        onClick={() => setIsOpen(!isOpen)}
        aria-label={t("User Menu")}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={user.avatarUrl} alt={t("Avatar")} className={styles.avatarImg} />
      </button>

      {isOpen && (
        <div className={styles.dropdownMenu}>
          {/* Area 1: The Identity Block */}
          <div className={styles.identityBlock}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={user.avatarUrl} alt={t("Avatar")} className={styles.identityAvatar} />
            <div className={styles.identityInfo}>
              <div className={styles.username}>{user.name}</div>
              <div className={styles.email}>{user.email}</div>
            </div>
          </div>

          <div className={styles.divider} />

          {/* Area 2: Assets & Usage */}
          <div className={styles.section}>
            <div className={styles.sectionHeader}>
              <div className={styles.sectionTitle}>
                <Key size={14} /> {t("Edge Tokens")}
              </div>
              <span className={styles.badge}>{stats.tokens} {t("active")}</span>
            </div>
            <button 
              className={styles.revokeBtn} 
              onClick={handleRevokeAllClick}
              disabled={isRevoking}
            >
              <ShieldAlert size={14} /> {isRevoking ? t("Revoking...") : t("Revoke All")}
            </button>
          </div>

          {/* Developer API Key Section */}
          <div className={styles.section}>
            <div className={styles.sectionHeader}>
              <div className={styles.sectionTitle}>
                <Terminal size={14} /> {t("Developer API Key")}
              </div>
              <span className={styles.badge} style={{ background: apiKeyInfo.hasKey ? 'rgba(16, 185, 129, 0.15)' : 'rgba(255, 255, 255, 0.05)', color: apiKeyInfo.hasKey ? '#10b981' : '#94a3b8' }}>
                {apiKeyInfo.hasKey ? t("Active") : t("None")}
              </span>
            </div>
            <button 
              className={styles.revokeBtn} 
              style={{ borderColor: 'rgba(255, 255, 255, 0.1)', color: '#94a3b8' }}
              onClick={handleOpenApiKeyModal}
            >
              <Key size={14} /> {t("Manage API Key")}
            </button>
          </div>

          <div className={styles.section}>
            <div className={styles.sectionHeader}>
              <div className={styles.sectionTitle}>
                <Activity size={14} /> {t("Hourly Quota")}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
                <span className={styles.usageText}>{stats.hourlyUsage} / {stats.hourlyLimit}</span>
                {stats.nextHourReset && <span style={{ fontSize: '10px', color: '#666', marginTop: '2px' }}>{t("Resets at")} {new Date(stats.nextHourReset).toLocaleTimeString(language, {hour: '2-digit', minute:'2-digit'})}</span>}
              </div>
            </div>
            <div className={styles.progressBarBg}>
              <div 
                className={styles.progressBarFill} 
                style={{ width: `${hourlyPercent}%` }} 
              />
            </div>
          </div>

          <div className={styles.section}>
            <div className={styles.sectionHeader}>
              <div className={styles.sectionTitle}>
                <Activity size={14} /> {t("Daily Quota")}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
                <span className={styles.usageText}>{stats.dailyUsage} / {stats.dailyLimit}</span>
                {stats.nextDayReset && <span style={{ fontSize: '10px', color: '#666', marginTop: '2px' }}>{t("Resets at")} {new Date(stats.nextDayReset).toLocaleTimeString(language, {hour: '2-digit', minute:'2-digit'})}</span>}
              </div>
            </div>
            <div className={styles.progressBarBg}>
              <div 
                className={styles.progressBarFill} 
                style={{ width: `${dailyPercent}%` }} 
              />
            </div>
          </div>

          <div className={styles.divider} />

          {/* Area 3: Docs & Support */}
          <div className={styles.menuList}>
            <Link href="/logs" className={styles.menuItem} onClick={() => setIsOpen(false)}>
              <Activity size={16} /> {t("Audit Logs")}
            </Link>
            <Link href="/docs" className={styles.menuItem} onClick={() => setIsOpen(false)}>
              <BookOpen size={16} /> {t("API Documentation")}
            </Link>
            <a href="https://github.com/AndrewWangDev/panic_design/issues" target="_blank" rel="noreferrer" className={styles.menuItem}>
              <Bug size={16} /> {t("Report an Issue")}
            </a>
          </div>

          <div className={styles.divider} />

          {/* Area 4: Logout */}
          <div className={styles.menuList}>
            <button className={styles.menuItemLogOut} onClick={() => { setIsLoggingOut(true); signOut(); }} disabled={isLoggingOut}>
              <LogOut size={16} /> {isLoggingOut ? t("Logging out...") : t("Log out")}
            </button>
            <button className={styles.menuItemDelete} onClick={handleDeleteClick}>
              <UserX size={16} /> {t("Delete Account")}
            </button>
          </div>
        </div>
      )}

      {/* Revoke Modal */}
      {showRevokeModal && (
        <div className={styles.modalOverlay}>
          <div className={styles.modalContent}>
            <div className={styles.modalHeader}>
              <ShieldAlert size={24} className={styles.modalIcon} />
              <div className={styles.modalTitle}>{t("Revoke All Tokens")}</div>
            </div>
            <div className={styles.modalBody}>
              {t("Revoke all active experiment tokens? The Gateway checks revocation on subsequent requests and can briefly reuse cached results.")}
            </div>
            <div className={styles.modalActions}>
              <button className={styles.cancelBtn} onClick={() => setShowRevokeModal(false)} disabled={isRevoking}>
                {t("Cancel")}
              </button>
              <button className={styles.confirmRevokeBtn} onClick={executeRevokeAll} disabled={isRevoking}>
                {isRevoking ? t("Revoking...") : t("Yes, Revoke All")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Account Modal */}
      {showDeleteModal && (
        <div className={styles.modalOverlay}>
          <div className={styles.modalContent}>
            <div className={styles.modalHeader}>
              <UserX size={24} className={styles.modalIconDelete} />
              <div className={styles.modalTitleDelete}>{t("Delete Account")}</div>
            </div>
            <div className={styles.modalBody}>
              {t("Delete your account? This removes or replaces the GitHub profile fields in your account record, revokes your Developer API Key, and marks your active experiment tokens as revoked.")}<br /><br />
              {t("Existing audit records remain subject to the retention policy. You will lose access to your remaining quota.")}
            </div>
            <div className={styles.modalActions}>
              <button className={styles.cancelBtn} onClick={() => setShowDeleteModal(false)} disabled={isDeleting}>
                {t("Cancel")}
              </button>
              <button className={styles.confirmDeleteBtn} onClick={executeDeleteAccount} disabled={isDeleting}>
                {isDeleting ? t("Deleting...") : t("Delete My Account")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Developer API Key Modal */}
      {showApiKeyModal && (
        <div className={styles.modalOverlay}>
          <div className={styles.modalContent} style={{ maxWidth: '460px' }}>
            <div className={styles.modalHeader}>
              <Terminal size={24} className={styles.modalIcon} style={{ color: '#10b981' }} />
              <div className={styles.modalTitle}>{t("Developer API Key")}</div>
            </div>
            <div className={styles.modalBody} style={{ fontSize: '13px', lineHeight: '1.6' }}>
              <LocalizedText
                message="Use this key with {agents} and {skill} to mint and revoke chaos experiment tokens without the Web UI."
                slots={{ agents: <strong>{t("AI Agent")} (Codex / Muse / Cursor)</strong>, skill: <code>SKILL.md</code> }}
              />
              
              {newlyCreatedKey ? (
                <div style={{ marginTop: '16px', background: 'rgba(16, 185, 129, 0.08)', border: '1px solid rgba(16, 185, 129, 0.3)', borderRadius: '8px', padding: '12px' }}>
                  <div style={{ color: '#10b981', fontWeight: 600, fontSize: '12px', marginBottom: '8px' }}>
                    {t("⚠️ Copy this key now! It will never be shown again:")}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', background: 'rgba(0,0,0,0.5)', padding: '8px 10px', borderRadius: '6px', fontFamily: 'monospace', fontSize: '11px', color: '#fff', wordBreak: 'break-all' }}>
                    <span style={{ flex: 1 }}>{newlyCreatedKey}</span>
                    <button
                      onClick={handleCopyKey}
                      style={{ background: '#10b981', border: 'none', borderRadius: '4px', padding: '5px 10px', color: '#000', fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}
                    >
                      {hasCopiedKey ? <><Check size={12} /> {t("Copied")}</> : <><Copy size={12} /> {t("Copy")}</>}
                    </button>
                  </div>
                </div>
              ) : apiKeyInfo.hasKey ? (
                <div style={{ marginTop: '16px', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '8px', padding: '12px' }}>
                  <div style={{ color: 'var(--text-secondary)', fontSize: '12px' }}>{t("Current Active Key Prefix:")}</div>
                  <div style={{ fontFamily: 'monospace', fontSize: '13px', color: '#10b981', marginTop: '4px' }}>
                    {apiKeyInfo.prefix}
                  </div>
                  {apiKeyInfo.createdAt && (
                    <div style={{ fontSize: '11px', color: '#666', marginTop: '4px' }}>
                      {t("Created:")} {new Date(apiKeyInfo.createdAt).toLocaleString(language)}
                    </div>
                  )}
                </div>
              ) : (
                <div style={{ marginTop: '14px', color: '#94a3b8' }}>
                  {t("You do not have an active API Key yet. Generating one allows Codex or CLI scripts to automate chaos engineering tests.")}
                </div>
              )}
            </div>
            <div className={styles.modalActions} style={{ display: 'flex', justifyContent: 'space-between', width: '100%' }}>
              <div>
                {apiKeyInfo.hasKey && !newlyCreatedKey && (
                  <button
                    className={styles.cancelBtn}
                    style={{ color: '#f87171', borderColor: 'rgba(248, 113, 113, 0.2)' }}
                    onClick={handleRevokeApiKey}
                    disabled={isKeyLoading}
                  >
                    {t("Revoke Key")}
                  </button>
                )}
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button className={styles.cancelBtn} onClick={() => setShowApiKeyModal(false)}>
                  {t("Close")}
                </button>
                <button
                  className={styles.confirmRevokeBtn}
                  style={{ background: '#10b981', color: '#000' }}
                  onClick={handleGenerateApiKey}
                  disabled={isKeyLoading}
                >
                  {isKeyLoading ? t("Generating...") : apiKeyInfo.hasKey ? t("Rotate Key") : t("Generate Key")}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
