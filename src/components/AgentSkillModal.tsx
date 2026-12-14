"use client";

import { LocalizedText, useLanguage } from '@/components/LanguageProvider';
import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import {
  X,
  Copy,
  Check,
  Bot,
  Terminal,
  Cpu,
  FileCode,
  ArrowRight,
  Sparkles,
  Download,
  Plug
} from 'lucide-react';
import styles from './AgentSkillModal.module.css';

interface AgentSkillModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type TabType = 'mcp' | 'cursor' | 'claude' | 'codex' | 'antigravity' | 'raw';

export default function AgentSkillModal({ isOpen, onClose }: AgentSkillModalProps) {
  const { t } = useLanguage();
  const [activeTab, setActiveTab] = useState<TabType>('mcp');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const prevOverflow = document.body.style.overflow;
    window.addEventListener('keydown', handleKeyDown);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen, onClose]);

  useEffect(() => {
    if (bodyRef.current) {
      bodyRef.current.scrollTop = 0;
    }
  }, [activeTab, isOpen]);

  if (!isOpen) return null;

  const copyToClipboard = (text: string, key: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => {
      setCopiedKey(null);
    }, 2000);
  };

  const cursorSkillCmd = `mkdir -p .cursor/skills/panic-design-chaos && curl -sSL https://panic.andrewwangdev.com/SKILL.md -o .cursor/skills/panic-design-chaos/SKILL.md`;
  const cursorSharedCmd = `mkdir -p .agents/skills/panic-design-chaos && curl -sSL https://panic.andrewwangdev.com/SKILL.md -o .agents/skills/panic-design-chaos/SKILL.md`;
  const claudeCmd = `mkdir -p .claude/skills/panic-design-chaos && curl -sSL https://panic.andrewwangdev.com/SKILL.md -o .claude/skills/panic-design-chaos/SKILL.md`;
  const codexCmd = `mkdir -p .agents/skills/panic-design-chaos && curl -sSL https://panic.andrewwangdev.com/SKILL.md -o .agents/skills/panic-design-chaos/SKILL.md`;
  const antigravityGlobalCmd = `mkdir -p ~/.gemini/antigravity/skills/panic-design-chaos && curl -sSL https://panic.andrewwangdev.com/SKILL.md -o ~/.gemini/antigravity/skills/panic-design-chaos/SKILL.md`;
  const antigravityWorkspaceCmd = `mkdir -p .gemini/skills/panic-design-chaos && curl -sSL https://panic.andrewwangdev.com/SKILL.md -o .gemini/skills/panic-design-chaos/SKILL.md`;
  const envCmd = `export PANIC_DESIGN_API_KEY="pd_live_..."`;
  const rawUrl = `https://panic.andrewwangdev.com/SKILL.md`;
  const mcpEndpoint = `https://panic.andrewwangdev.com/api/mcp`;
  const mcpJsonConfig = `{
  "mcpServers": {
    "panic-design": {
      "url": "https://panic.andrewwangdev.com/api/mcp",
      "headers": {
        "Authorization": "Bearer \${PANIC_DESIGN_API_KEY}"
      }
    }
  }
}`;
  const mcpClaudeCmd = `claude mcp add --transport http panic-design https://panic.andrewwangdev.com/api/mcp --header "Authorization: Bearer $PANIC_DESIGN_API_KEY"`;

  return (
    <div
      className={styles.overlay}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="agent-skill-modal-title"
    >
      <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className={styles.header}>
          <div className={styles.headerGlow} />
          <div className={styles.titleArea}>
            <div className={styles.badge}>
              <Sparkles size={12} />
              <span>{t("M2M Agent Skills")}</span>
            </div>
            <h2 id="agent-skill-modal-title" className={styles.title}>{t("Connect Panic Design to AI Agents")}</h2>
            <p className={styles.subtitle}>
              {t("Equip Cursor, Claude Code, Codex, or Antigravity with edge chaos injection superpowers.")}
            </p>
          </div>
          <button className={styles.closeBtn} onClick={onClose} aria-label={t("Close modal")}>
            <X size={18} />
          </button>
        </div>

        {/* Ecosystem Tabs */}
        <div className={styles.tabs}>
          <button
            className={`${styles.tab} ${activeTab === 'mcp' ? styles.activeTab : ''}`}
            onClick={() => setActiveTab('mcp')}
          >
            <Plug size={15} />
            <span>{t("Remote MCP")}</span>
          </button>
          <button
            className={`${styles.tab} ${activeTab === 'cursor' ? styles.activeTab : ''}`}
            onClick={() => setActiveTab('cursor')}
          >
            <Bot size={15} />
            <span>Cursor</span>
          </button>
          <button
            className={`${styles.tab} ${activeTab === 'claude' ? styles.activeTab : ''}`}
            onClick={() => setActiveTab('claude')}
          >
            <Terminal size={15} />
            <span>Claude Code</span>
          </button>
          <button
            className={`${styles.tab} ${activeTab === 'codex' ? styles.activeTab : ''}`}
            onClick={() => setActiveTab('codex')}
          >
            <Cpu size={15} />
            <span>{t("Codex / Open Agents")}</span>
          </button>
          <button
            className={`${styles.tab} ${activeTab === 'antigravity' ? styles.activeTab : ''}`}
            onClick={() => setActiveTab('antigravity')}
          >
            <Sparkles size={15} />
            <span>Antigravity</span>
          </button>
          <button
            className={`${styles.tab} ${activeTab === 'raw' ? styles.activeTab : ''}`}
            onClick={() => setActiveTab('raw')}
          >
            <FileCode size={15} />
            <span>{t("Raw SKILL.md")}</span>
          </button>
        </div>

        {/* Tab Body */}
        <div ref={bodyRef} className={styles.body}>
          {activeTab === 'mcp' && (
            <>
              <p className={styles.tabDesc}>
                <LocalizedText
                  message="Connect from a client with authenticated {protocol} support. The server exposes tools ({tools})."
                  slots={{
                    protocol: <strong>Remote Streamable HTTP MCP</strong>,
                    tools: <><code>panic_mint_chaos_token</code>, <code>panic_list_chaos_tokens</code>, <code>panic_revoke_chaos_token</code>, <code>panic_revoke_all_chaos_tokens</code>, <code>panic_get_quota_status</code>, <code>panic_query_audit_logs</code></>,
                  }}
                />
              </p>

              <div className={styles.codeSection}>
                <div className={styles.codeLabel}>
                  <span>{t("1. Remote MCP Endpoint URL")}</span>
                </div>
                <div className={styles.codeBox}>
                  <div className={styles.codeText}>{mcpEndpoint}</div>
                  <button
                    className={`${styles.copyBtn} ${copiedKey === 'mcp-url' ? styles.copiedBtn : ''}`}
                    onClick={() => copyToClipboard(mcpEndpoint, 'mcp-url')}
                  >
                    {copiedKey === 'mcp-url' ? (
                      <>
                        <Check size={13} /> {t("Copied!")}
                      </>
                    ) : (
                      <>
                        <Copy size={13} /> {t("Copy")}
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className={styles.codeSection}>
                <div className={styles.codeLabel}>
                  <span>{t("2. MCP JSON example for Cursor (.cursor/mcp.json)")}</span>
                </div>
                <div className={`${styles.codeBox} ${styles.codeBoxMultiline}`}>
                  <pre className={`${styles.codeText} ${styles.codePre}`}>{mcpJsonConfig}</pre>
                  <button
                    className={`${styles.copyBtn} ${copiedKey === 'mcp-json' ? styles.copiedBtn : ''}`}
                    onClick={() => copyToClipboard(mcpJsonConfig, 'mcp-json')}
                  >
                    {copiedKey === 'mcp-json' ? (
                      <>
                        <Check size={13} /> {t("Copied!")}
                      </>
                    ) : (
                      <>
                        <Copy size={13} /> {t("Copy")}
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className={styles.codeSection}>
                <div className={styles.codeLabel}>
                  <span>{t("3. Claude Code CLI One-Liner")}</span>
                </div>
                <div className={styles.codeBox}>
                  <div className={styles.codeText}>{mcpClaudeCmd}</div>
                  <button
                    className={`${styles.copyBtn} ${copiedKey === 'mcp-claude' ? styles.copiedBtn : ''}`}
                    onClick={() => copyToClipboard(mcpClaudeCmd, 'mcp-claude')}
                  >
                    {copiedKey === 'mcp-claude' ? (
                      <>
                        <Check size={13} /> {t("Copied!")}
                      </>
                    ) : (
                      <>
                        <Copy size={13} /> {t("Copy")}
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className={styles.tipBox}>
                <strong>{t("⚡ Best Practice:")}</strong>{' '}
                <LocalizedText
                  message="Pair Remote MCP (for typed token & telemetry tools) with {skill} (for chaos experiment workflows), then route test traffic through {gateway} with {header}."
                  slots={{ skill: <code>SKILL.md</code>, gateway: <code>https://gateway.andrewwangdev.com</code>, header: <code>X-Chaos-Token</code> }}
                />
              </div>
            </>
          )}

          {activeTab === 'cursor' && (
            <>
              <p className={styles.tabDesc}>
                {t("Install the Skill in a Cursor workspace with Skills enabled. Ask your agent to run an authorized experiment and verify how the client handles retries, timeouts, or fallbacks.")}
              </p>

              <div className={styles.codeSection}>
                <div className={styles.codeLabel}>
                  <span>{t("1. Install Workspace Skill (Recommended)")}</span>
                </div>
                <div className={styles.codeBox}>
                  <div className={styles.codeText}>{cursorSkillCmd}</div>
                  <button
                    className={`${styles.copyBtn} ${copiedKey === 'cursor-skill-cmd' ? styles.copiedBtn : ''}`}
                    onClick={() => copyToClipboard(cursorSkillCmd, 'cursor-skill-cmd')}
                  >
                    {copiedKey === 'cursor-skill-cmd' ? (
                      <>
                        <Check size={13} /> {t("Copied!")}
                      </>
                    ) : (
                      <>
                        <Copy size={13} /> {t("Copy")}
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className={styles.codeSection}>
                <div className={styles.codeLabel}>
                  <span>{t("Alternative: Cross-Agent Standard (.agents/skills)")}</span>
                </div>
                <div className={styles.codeBox}>
                  <div className={styles.codeText}>{cursorSharedCmd}</div>
                  <button
                    className={`${styles.copyBtn} ${copiedKey === 'cursor-shared-cmd' ? styles.copiedBtn : ''}`}
                    onClick={() => copyToClipboard(cursorSharedCmd, 'cursor-shared-cmd')}
                  >
                    {copiedKey === 'cursor-shared-cmd' ? (
                      <>
                        <Check size={13} /> {t("Copied!")}
                      </>
                    ) : (
                      <>
                        <Copy size={13} /> {t("Copy")}
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className={styles.tipBox}>
                <strong>{t("💡 Quick Prompt Example:")}</strong>
                <div style={{ marginTop: '4px', fontStyle: 'italic', color: '#e4e4e7' }}>
                  {t("“@panic-design-chaos Inject a 502 Bad Gateway to our mock payment endpoint and verify the circuit breaker opens as expected.”")}
                </div>
              </div>
            </>
          )}

          {activeTab === 'claude' && (
            <>
              <p className={styles.tabDesc}>
                <LocalizedText
                  message="Install the Skill in your project’s {directory} directory. Use it to guide an authorized HTTP experiment with Claude Code."
                  slots={{ directory: <code>.claude/skills/</code> }}
                />
              </p>

              <div className={styles.codeSection}>
                <div className={styles.codeLabel}>
                  <span>{t("1. Install Project Skill")}</span>
                </div>
                <div className={styles.codeBox}>
                  <div className={styles.codeText}>{claudeCmd}</div>
                  <button
                    className={`${styles.copyBtn} ${copiedKey === 'claude-cmd' ? styles.copiedBtn : ''}`}
                    onClick={() => copyToClipboard(claudeCmd, 'claude-cmd')}
                  >
                    {copiedKey === 'claude-cmd' ? (
                      <>
                        <Check size={13} /> {t("Copied!")}
                      </>
                    ) : (
                      <>
                        <Copy size={13} /> {t("Copy")}
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className={styles.codeSection}>
                <div className={styles.codeLabel}>
                  <span>{t("2. Provide Developer API Key")}</span>
                </div>
                <div className={styles.codeBox}>
                  <div className={styles.codeText}>{envCmd}</div>
                  <button
                    className={`${styles.copyBtn} ${copiedKey === 'claude-env' ? styles.copiedBtn : ''}`}
                    onClick={() => copyToClipboard(envCmd, 'claude-env')}
                  >
                    {copiedKey === 'claude-env' ? (
                      <>
                        <Check size={13} /> {t("Copied!")}
                      </>
                    ) : (
                      <>
                        <Copy size={13} /> {t("Copy")}
                      </>
                    )}
                  </button>
                </div>
              </div>
            </>
          )}

          {activeTab === 'codex' && (
            <>
              <p className={styles.tabDesc}>
                <LocalizedText
                  message="Install the project Skill in {directory} for Codex. For other clients, use the skill location and format supported by that client."
                  slots={{ directory: <code>.agents/skills/</code> }}
                />
              </p>

              <div className={styles.codeSection}>
                <div className={styles.codeLabel}>
                  <span>{t("1. Install Standard Project Skill")}</span>
                </div>
                <div className={styles.codeBox}>
                  <div className={styles.codeText}>{codexCmd}</div>
                  <button
                    className={`${styles.copyBtn} ${copiedKey === 'codex-cmd' ? styles.copiedBtn : ''}`}
                    onClick={() => copyToClipboard(codexCmd, 'codex-cmd')}
                  >
                    {copiedKey === 'codex-cmd' ? (
                      <>
                        <Check size={13} /> {t("Copied!")}
                      </>
                    ) : (
                      <>
                        <Copy size={13} /> {t("Copy")}
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className={styles.codeSection}>
                <div className={styles.codeLabel}>
                  <span>{t("2. Provide Developer API Key")}</span>
                </div>
                <div className={styles.codeBox}>
                  <div className={styles.codeText}>{envCmd}</div>
                  <button
                    className={`${styles.copyBtn} ${copiedKey === 'codex-env' ? styles.copiedBtn : ''}`}
                    onClick={() => copyToClipboard(envCmd, 'codex-env')}
                  >
                    {copiedKey === 'codex-env' ? (
                      <>
                        <Check size={13} /> {t("Copied!")}
                      </>
                    ) : (
                      <>
                        <Copy size={13} /> {t("Copy")}
                      </>
                    )}
                  </button>
                </div>
              </div>
            </>
          )}

          {activeTab === 'antigravity' && (
            <>
              <p className={styles.tabDesc}>
                {t("Use the Skill in an Antigravity workspace that supports Agent Skills. Follow the workspace configuration for shared test runs.")}
              </p>

              <div className={styles.codeSection}>
                <div className={styles.codeLabel}>
                  <span>{t("Option A: Install to Antigravity Global Skills")}</span>
                </div>
                <div className={styles.codeBox}>
                  <div className={styles.codeText}>{antigravityGlobalCmd}</div>
                  <button
                    className={`${styles.copyBtn} ${copiedKey === 'antigravity-global-cmd' ? styles.copiedBtn : ''}`}
                    onClick={() => copyToClipboard(antigravityGlobalCmd, 'antigravity-global-cmd')}
                  >
                    {copiedKey === 'antigravity-global-cmd' ? (
                      <>
                        <Check size={13} /> {t("Copied!")}
                      </>
                    ) : (
                      <>
                        <Copy size={13} /> {t("Copy")}
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className={styles.codeSection}>
                <div className={styles.codeLabel}>
                  <span>{t("Option B: Install to Project Workspace (.gemini/skills)")}</span>
                </div>
                <div className={styles.codeBox}>
                  <div className={styles.codeText}>{antigravityWorkspaceCmd}</div>
                  <button
                    className={`${styles.copyBtn} ${copiedKey === 'antigravity-ws-cmd' ? styles.copiedBtn : ''}`}
                    onClick={() => copyToClipboard(antigravityWorkspaceCmd, 'antigravity-ws-cmd')}
                  >
                    {copiedKey === 'antigravity-ws-cmd' ? (
                      <>
                        <Check size={13} /> {t("Copied!")}
                      </>
                    ) : (
                      <>
                        <Copy size={13} /> {t("Copy")}
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className={styles.tipBox}>
                <strong>{t("Experiment verification:")}</strong> {t("Compare the observed HTTP response with the corresponding audit event for observable HTTP 444 loss signals, response mutation, and latency scenarios.")}
              </div>
            </>
          )}

          {activeTab === 'raw' && (
            <>
              <p className={styles.tabDesc}>
                <LocalizedText
                  message="Download {skill} for the Agent workflow, REST examples, and MCP connection details."
                  slots={{ skill: <code>SKILL.md</code> }}
                />
              </p>

              <div className={styles.codeSection}>
                <div className={styles.codeLabel}>
                  <span>{t("Public Skill URL")}</span>
                </div>
                <div className={styles.codeBox}>
                  <div className={styles.codeText}>{rawUrl}</div>
                  <button
                    className={`${styles.copyBtn} ${copiedKey === 'raw-url' ? styles.copiedBtn : ''}`}
                    onClick={() => copyToClipboard(rawUrl, 'raw-url')}
                  >
                    {copiedKey === 'raw-url' ? (
                      <>
                        <Check size={13} /> {t("Copied!")}
                      </>
                    ) : (
                      <>
                        <Copy size={13} /> {t("Copy")}
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div style={{ display: 'flex', gap: '10px' }}>
                <a
                  href="/SKILL.md"
                  target="_blank"
                  rel="noopener noreferrer"
                  className={styles.copyBtn}
                  style={{ padding: '8px 16px', textDecoration: 'none' }}
                >
                  <FileCode size={14} /> {t("Open in Browser")}
                </a>
                <a
                  href="/SKILL.md"
                  download="panic-design-chaos-SKILL.md"
                  className={styles.copyBtn}
                  style={{ padding: '8px 16px', textDecoration: 'none' }}
                >
                  <Download size={14} /> {t("Download File")}
                </a>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className={styles.footer}>
          <div className={styles.footerNote}>
            <span>
              <LocalizedText
                message="🔑 Requires Developer API Key ({prefix}) from the user menu. Keep credentials out of shared MCP settings and logs."
                slots={{ prefix: <code>pd_live_...</code> }}
              />
            </span>
          </div>
          <Link href="/docs#agent-integration" className={styles.docsLink} onClick={onClose}>
            <span>{t("View Full M2M Spec")}</span>
            <ArrowRight size={13} />
          </Link>
        </div>
      </div>
    </div>
  );
}
