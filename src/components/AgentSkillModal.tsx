"use client";

import { LocalizedText, useLanguage } from '@/components/LanguageProvider';
import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import {
  X,
  Copy,
  Check,
  AlertCircle,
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
export type CopyFeedbackState = { key: string; status: 'copied' | 'failed' } | null;

export async function writeTextToClipboard(
  text: string,
  clipboard?: Pick<Clipboard, 'writeText'> | null
): Promise<boolean> {
  const target = clipboard !== undefined
    ? clipboard
    : typeof navigator !== 'undefined'
      ? navigator.clipboard
      : null;

  if (!target || typeof target.writeText !== 'function') {
    return false;
  }

  try {
    await target.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function createCopyFeedbackController(
  onChange: (state: CopyFeedbackState) => void,
  writeText: (text: string) => Promise<boolean> = writeTextToClipboard
) {
  let requestSeq = 0;
  let resetTimer: ReturnType<typeof setTimeout> | null = null;

  const clearTimer = () => {
    if (resetTimer !== null) {
      clearTimeout(resetTimer);
      resetTimer = null;
    }
  };

  return {
    async copy(text: string, key: string): Promise<boolean> {
      const currentSeq = ++requestSeq;
      clearTimer();
      onChange(null);

      const succeeded = await writeText(text);
      if (requestSeq !== currentSeq) return false;

      onChange({ key, status: succeeded ? 'copied' : 'failed' });
      resetTimer = setTimeout(() => {
        if (requestSeq === currentSeq) {
          onChange(null);
          resetTimer = null;
        }
      }, succeeded ? 2000 : 3500);
      return succeeded;
    },
    cancel() {
      requestSeq += 1;
      clearTimer();
      onChange(null);
    },
  };
}

export default function AgentSkillModal({ isOpen, onClose }: AgentSkillModalProps) {
  const { t } = useLanguage();
  const [activeTab, setActiveTab] = useState<TabType>('mcp');
  const [copyFeedback, setCopyFeedback] = useState<CopyFeedbackState>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const copyControllerRef = useRef<ReturnType<typeof createCopyFeedbackController> | null>(null);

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
      copyControllerRef.current?.cancel();
    };
  }, [isOpen, onClose]);

  useEffect(() => {
    if (bodyRef.current) {
      bodyRef.current.scrollTop = 0;
    }
  }, [activeTab, isOpen]);

  if (!isOpen) return null;

  const copyToClipboard = async (text: string, key: string) => {
    if (copyControllerRef.current === null) {
      copyControllerRef.current = createCopyFeedbackController(setCopyFeedback);
    }
    await copyControllerRef.current.copy(text, key);
  };

  const renderCopyButton = (text: string, key: string) => {
    const status = copyFeedback?.key === key ? copyFeedback.status : null;
    return (
      <button
        type="button"
        aria-live="polite"
        className={`${styles.copyBtn} ${status === 'copied' ? styles.copiedBtn : status === 'failed' ? styles.copyFailedBtn : ''}`}
        onClick={() => {
          void copyToClipboard(text, key);
        }}
      >
        {status === 'copied' ? (
          <>
            <Check size={13} /> {t("Copied!")}
          </>
        ) : status === 'failed' ? (
          <>
            <AlertCircle size={13} /> {t("Copy failed — copy manually")}
          </>
        ) : (
          <>
            <Copy size={13} /> {t("Copy")}
          </>
        )}
      </button>
    );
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
                  {renderCopyButton(mcpEndpoint, 'mcp-url')}
                </div>
              </div>

              <div className={styles.codeSection}>
                <div className={styles.codeLabel}>
                  <span>{t("2. MCP JSON example for Cursor (.cursor/mcp.json)")}</span>
                </div>
                <div className={`${styles.codeBox} ${styles.codeBoxMultiline}`}>
                  <pre className={`${styles.codeText} ${styles.codePre}`}>{mcpJsonConfig}</pre>
                  {renderCopyButton(mcpJsonConfig, 'mcp-json')}
                </div>
              </div>

              <div className={styles.codeSection}>
                <div className={styles.codeLabel}>
                  <span>{t("3. Claude Code CLI One-Liner")}</span>
                </div>
                <div className={styles.codeBox}>
                  <div className={styles.codeText}>{mcpClaudeCmd}</div>
                  {renderCopyButton(mcpClaudeCmd, 'mcp-claude')}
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
                  {renderCopyButton(cursorSkillCmd, 'cursor-skill-cmd')}
                </div>
              </div>

              <div className={styles.codeSection}>
                <div className={styles.codeLabel}>
                  <span>{t("Alternative: Cross-Agent Standard (.agents/skills)")}</span>
                </div>
                <div className={styles.codeBox}>
                  <div className={styles.codeText}>{cursorSharedCmd}</div>
                  {renderCopyButton(cursorSharedCmd, 'cursor-shared-cmd')}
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
                  {renderCopyButton(claudeCmd, 'claude-cmd')}
                </div>
              </div>

              <div className={styles.codeSection}>
                <div className={styles.codeLabel}>
                  <span>{t("2. Provide Developer API Key")}</span>
                </div>
                <div className={styles.codeBox}>
                  <div className={styles.codeText}>{envCmd}</div>
                  {renderCopyButton(envCmd, 'claude-env')}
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
                  {renderCopyButton(codexCmd, 'codex-cmd')}
                </div>
              </div>

              <div className={styles.codeSection}>
                <div className={styles.codeLabel}>
                  <span>{t("2. Provide Developer API Key")}</span>
                </div>
                <div className={styles.codeBox}>
                  <div className={styles.codeText}>{envCmd}</div>
                  {renderCopyButton(envCmd, 'codex-env')}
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
                  {renderCopyButton(antigravityGlobalCmd, 'antigravity-global-cmd')}
                </div>
              </div>

              <div className={styles.codeSection}>
                <div className={styles.codeLabel}>
                  <span>{t("Option B: Install to Project Workspace (.gemini/skills)")}</span>
                </div>
                <div className={styles.codeBox}>
                  <div className={styles.codeText}>{antigravityWorkspaceCmd}</div>
                  {renderCopyButton(antigravityWorkspaceCmd, 'antigravity-ws-cmd')}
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
                  {renderCopyButton(rawUrl, 'raw-url')}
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
