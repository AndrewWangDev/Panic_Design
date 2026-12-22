"use client";

import { LocalizedText, useLanguage } from '@/components/LanguageProvider';
import React, { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import { Key, Activity, BookOpen, Bug, LogOut, ShieldAlert, UserX, Terminal, Copy, Check, AlertCircle } from 'lucide-react';
import { signOut } from 'next-auth/react';
import styles from './UserDropdown.module.css';
import { writeTextToClipboard } from './AgentSkillModal';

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
  const [revokeAllError, setRevokeAllError] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  
  // Developer API Key Modal states
  const [showApiKeyModal, setShowApiKeyModal] = useState(false);
  const [confirmRevokeKey, setConfirmRevokeKey] = useState(false);
  const [apiKeyError, setApiKeyError] = useState<string | null>(null);
  const [apiKeyInfo, setApiKeyInfo] = useState<{ hasKey: boolean; prefix: string | null; createdAt: string | null }>({
    hasKey: false,
    prefix: null,
    createdAt: null
  });
  const [newlyCreatedKey, setNewlyCreatedKey] = useState<string | null>(null);
  const [isKeyLoading, setIsKeyLoading] = useState(false);
  const [copyKeyStatus, setCopyKeyStatus] = useState<'idle' | 'copied' | 'failed'>('idle');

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
    setConfirmRevokeKey(false);
    setApiKeyError(null);
    setNewlyCreatedKey(null);
    setCopyKeyStatus('idle');
    fetchApiKeyInfo();
  };

  const handleGenerateApiKey = async () => {
    setIsKeyLoading(true);
    setApiKeyError(null);
    setConfirmRevokeKey(false);
    try {
      const res = await fetch('/api/user/api-key', { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        setNewlyCreatedKey(data.apiKey);
        setCopyKeyStatus('idle');
        setApiKeyInfo({
          hasKey: true,
          prefix: data.prefix,
          createdAt: data.createdAt
        });
      } else {
        setApiKeyError(t("Could not generate a Developer API Key. Please refresh your session and try again."));
      }
    } catch (e) {
      console.error(e);
      setApiKeyError(t("Could not generate a Developer API Key. Check your connection and try again."));
    }
    setIsKeyLoading(false);
  };

  const handleRevokeApiKey = async () => {
    setIsKeyLoading(true);
    setApiKeyError(null);
    try {
      const res = await fetch('/api/user/api-key', { method: 'DELETE' });
      if (res.ok) {
        setApiKeyInfo({ hasKey: false, prefix: null, createdAt: null });
        setNewlyCreatedKey(null);
        setConfirmRevokeKey(false);
      } else {
        setApiKeyError(t("Could not revoke the Developer API Key. Please refresh your session and try again."));
      }
    } catch (e) {
      console.error(e);
      setApiKeyError(t("Could not revoke the Developer API Key. Check your connection and try again."));
    }
    setIsKeyLoading(false);
  };

  const handleCopyKey = async () => {
    if (!newlyCreatedKey) return;
    setCopyKeyStatus('idle');
    const ok = await writeTextToClipboard(newlyCreatedKey);
    setCopyKeyStatus(ok ? 'copied' : 'failed');
    setTimeout(() => setCopyKeyStatus('idle'), ok ? 2000 : 3500);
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
        setConfirmRevokeKey(false);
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
    setRevokeAllError(null);
    setShowRevokeModal(true);
    setIsOpen(false);
  };

  const executeRevokeAll = async () => {
    setIsRevoking(true);
    setRevokeAllError(null);
    try {
      const res = await fetch('/api/user/revoke-all', { method: 'POST' });
      if (res.ok) {
        setStats(s => ({ ...s, tokens: 0 }));
        setShowRevokeModal(false);
        if (window.location.pathname === '/dashboard') {
          window.location.reload();
        }
      } else {
        setRevokeAllError(t("Could not revoke active experiment tokens. Please refresh your session and try again."));
      }
    } catch (e) {
      console.error(e);
      setRevokeAllError(t("Could not revoke active experiment tokens. Check your connection and try again."));
    }
    setIsRevoking(false);
  };

  const handleDeleteClick = () => {
    setDeleteError(null);
    setShowDeleteModal(true);
    setIsOpen(false);
  };

  const executeDeleteAccount = async () => {
    setIsDeleting(true);
    setDeleteError(null);
    try {
      const res = await fetch('/api/user/delete', { method: 'POST' });
      if (res.ok) {
        // Force a hard replacement navigation to purge Next.js App Router cache and session state without backward history.
        window.location.replace('/');
      } else {
        setDeleteError(t("Could not delete your account. Please refresh your session and try again."));
      }
    } catch (e) {
      console.error(e);
      setDeleteError(t("Could not delete your account. Check your connection and try again."));
    }
    setIsDeleting(false);
  };

  const hourlyPercent = Math.min((stats.hourlyUsage / Math.max(stats.hourlyLimit, 1)) * 100, 100);
  const dailyPercent = Math.min((stats.dailyUsage / Math.max(stats.dailyLimit, 1)) * 100, 100);

  return (
    <div className={styles.dropdownContainer} ref={dropdownRef}>
      <button 
        type="button"
        className={styles.avatarBtn} 
        onClick={() => setIsOpen(!isOpen)}
        aria-label={t("User Menu")}
        aria-expanded={isOpen}
        aria-haspopup="menu"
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
              <span className={`${styles.badge} ${apiKeyInfo.hasKey ? styles.badgeActive : styles.badgeInactive}`}>
                {apiKeyInfo.hasKey ? t("Active") : t("None")}
              </span>
            </div>
            <button 
              type="button"
              className={styles.secondaryActionBtn}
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
                {stats.nextHourReset && <span className={styles.resetHint}>{t("Resets at")} {new Date(stats.nextHourReset).toLocaleTimeString(language, {hour: '2-digit', minute:'2-digit'})}</span>}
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
                {stats.nextDayReset && <span className={styles.resetHint}>{t("Resets at")} {new Date(stats.nextDayReset).toLocaleTimeString(language, {hour: '2-digit', minute:'2-digit'})}</span>}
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
            <a href="https://github.com/AndrewWangDev/Panic_Design/issues" target="_blank" rel="noreferrer" className={styles.menuItem}>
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
        <div
          className={styles.modalOverlay}
          role="dialog"
          aria-modal="true"
          aria-labelledby="revoke-all-modal-title"
          onClick={() => !isRevoking && setShowRevokeModal(false)}
        >
          <div className={styles.modalContent} onClick={(e) => e.stopPropagation()}>
            <div className={styles.modalHeader}>
              <ShieldAlert size={24} className={styles.modalIcon} aria-hidden="true" />
              <div id="revoke-all-modal-title" className={styles.modalTitle}>{t("Revoke All Tokens")}</div>
            </div>
            <div className={styles.modalBody}>
              {t("Revoke all active experiment tokens? The Gateway checks revocation on subsequent requests and can briefly reuse cached results.")}
              {revokeAllError && (
                <div className={styles.inlineAlert} role="alert">
                  <AlertCircle size={15} aria-hidden="true" />
                  <span>{revokeAllError}</span>
                </div>
              )}
            </div>
            <div className={styles.modalActions}>
              <button type="button" className={styles.cancelBtn} onClick={() => setShowRevokeModal(false)} disabled={isRevoking}>
                {t("Cancel")}
              </button>
              <button type="button" className={styles.confirmRevokeBtn} onClick={executeRevokeAll} disabled={isRevoking}>
                {isRevoking ? t("Revoking...") : t("Yes, Revoke All")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Account Modal */}
      {showDeleteModal && (
        <div
          className={styles.modalOverlay}
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-account-modal-title"
          onClick={() => !isDeleting && setShowDeleteModal(false)}
        >
          <div className={styles.modalContent} onClick={(e) => e.stopPropagation()}>
            <div className={styles.modalHeader}>
              <UserX size={24} className={styles.modalIconDelete} aria-hidden="true" />
              <div id="delete-account-modal-title" className={styles.modalTitleDelete}>{t("Delete Account")}</div>
            </div>
            <div className={styles.modalBody}>
              <p className={styles.deleteConfirmLead}>
                {t("Are you sure you want to delete your current account?")}
              </p>
              <ul className={styles.deleteConfirmList}>
                <li>{t("Once deleted, your account cannot be recovered and all remaining quota will be lost.")}</li>
                <li>{t("Unless otherwise required by applicable law, your personal profile information will be deleted or anonymized.")}</li>
                <li>{t("Active experiment tokens and your Developer API Key will be revoked.")}</li>
                <li>
                  <LocalizedText
                    message="For more details, please see our {privacyPolicy}."
                    slots={{
                      privacyPolicy: (
                        <Link
                          href="/privacy"
                          target="_blank"
                          rel="noopener noreferrer"
                          className={styles.modalInlineLink}
                        >
                          {t("Privacy Policy")}
                        </Link>
                      ),
                    }}
                  />
                </li>
              </ul>
              {deleteError && (
                <div className={styles.inlineAlert} role="alert">
                  <AlertCircle size={15} aria-hidden="true" />
                  <span>{deleteError}</span>
                </div>
              )}
            </div>
            <div className={styles.modalActions}>
              <button type="button" className={styles.cancelBtn} onClick={() => setShowDeleteModal(false)} disabled={isDeleting}>
                {t("Cancel")}
              </button>
              <button type="button" className={styles.confirmDeleteBtn} onClick={executeDeleteAccount} disabled={isDeleting}>
                {isDeleting ? t("Deleting...") : t("Delete My Account")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Developer API Key Modal */}
      {showApiKeyModal && (
        <div
          className={styles.modalOverlay}
          role="dialog"
          aria-modal="true"
          aria-labelledby="api-key-modal-title"
          onClick={() => !isKeyLoading && setShowApiKeyModal(false)}
        >
          <div className={styles.modalContent} style={{ maxWidth: '460px' }} onClick={(e) => e.stopPropagation()}>
            <div className={styles.modalHeader}>
              <Terminal size={24} className={styles.modalIconKey} aria-hidden="true" />
              <div id="api-key-modal-title" className={styles.modalTitle}>
                {confirmRevokeKey ? t("Revoke Developer API Key?") : t("Developer API Key")}
              </div>
            </div>

            {confirmRevokeKey ? (
              <>
                <div className={styles.modalBody}>
                  {t("This immediately invalidates your current API key. Any MCP client, CLI script, or agent using it will receive 401 errors until updated with a new key.")}
                  {apiKeyError && (
                    <div className={styles.inlineAlert} role="alert">
                      <AlertCircle size={15} aria-hidden="true" />
                      <span>{apiKeyError}</span>
                    </div>
                  )}
                </div>
                <div className={styles.modalActions}>
                  <button
                    type="button"
                    className={styles.cancelBtn}
                    onClick={() => { setConfirmRevokeKey(false); setApiKeyError(null); }}
                    disabled={isKeyLoading}
                  >
                    {t("Cancel")}
                  </button>
                  <button
                    type="button"
                    className={styles.confirmDeleteBtn}
                    onClick={handleRevokeApiKey}
                    disabled={isKeyLoading}
                  >
                    {isKeyLoading ? t("Revoking...") : t("Revoke API Key")}
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className={styles.modalBody} style={{ fontSize: '13px', lineHeight: '1.6' }}>
                  <LocalizedText
                    message="Use this key with {agents} and {skill} to mint and revoke chaos experiment tokens without the Web UI."
                    slots={{ agents: <strong>{t("AI Agent")} (Cursor / Claude Code / Codex / Antigravity)</strong>, skill: <code>SKILL.md</code> }}
                  />

                  {apiKeyError && (
                    <div className={styles.inlineAlert} role="alert">
                      <AlertCircle size={15} aria-hidden="true" />
                      <span>{apiKeyError}</span>
                    </div>
                  )}

                  {newlyCreatedKey ? (
                    <div className={styles.newKeyCard}>
                      <div className={styles.newKeyWarning}>
                        {t("⚠️ Copy this key now! It will never be shown again:")}
                      </div>
                      <div className={styles.newKeyRow}>
                        <span className={styles.newKeyValue}>{newlyCreatedKey}</span>
                        <button
                          type="button"
                          onClick={handleCopyKey}
                          className={`${styles.copyKeyBtn} ${copyKeyStatus === 'failed' ? styles.copyKeyFailed : ''}`}
                        >
                          {copyKeyStatus === 'copied' ? (
                            <><Check size={13} aria-hidden="true" /> {t("Copied")}</>
                          ) : copyKeyStatus === 'failed' ? (
                            <><AlertCircle size={13} aria-hidden="true" /> {t("Copy failed — copy manually")}</>
                          ) : (
                            <><Copy size={13} aria-hidden="true" /> {t("Copy")}</>
                          )}
                        </button>
                      </div>
                    </div>
                  ) : apiKeyInfo.hasKey ? (
                    <div className={styles.activeKeyCard}>
                      <div className={styles.activeKeyLabel}>{t("Current Active Key Prefix:")}</div>
                      <div className={styles.activeKeyPrefix}>
                        {apiKeyInfo.prefix}
                      </div>
                      {apiKeyInfo.createdAt && (
                        <div className={styles.activeKeyDate}>
                          {t("Created:")} {new Date(apiKeyInfo.createdAt).toLocaleString(language)}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className={styles.emptyKeyHint}>
                      {t("You do not have an active API Key yet. Generating one allows Codex or CLI scripts to automate chaos engineering tests.")}
                    </div>
                  )}
                </div>
                <div className={styles.modalActionsSplit}>
                  <div>
                    {apiKeyInfo.hasKey && !newlyCreatedKey && (
                      <button
                        type="button"
                        className={styles.dangerOutlineBtn}
                        onClick={() => { setApiKeyError(null); setConfirmRevokeKey(true); }}
                        disabled={isKeyLoading}
                      >
                        {t("Revoke Key")}
                      </button>
                    )}
                  </div>
                  <div className={styles.modalActionsGroup}>
                    <button type="button" className={styles.cancelBtn} onClick={() => setShowApiKeyModal(false)} disabled={isKeyLoading}>
                      {t("Close")}
                    </button>
                    <button
                      type="button"
                      className={styles.primaryKeyBtn}
                      onClick={handleGenerateApiKey}
                      disabled={isKeyLoading}
                    >
                      {isKeyLoading ? t("Generating...") : apiKeyInfo.hasKey ? t("Rotate Key") : t("Generate Key")}
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
