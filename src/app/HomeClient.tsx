"use client";

import { useLanguage } from '@/components/LanguageProvider';
import { localizeText } from '@/lib/i18n';
import React, { useState, useEffect, useRef } from 'react';
import { Zap, ShieldAlert, Globe2, ArrowRight, Cpu, Bot, Info } from 'lucide-react';
import { useSession } from 'next-auth/react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import styles from './page.module.css';
import AgentSkillModal from '@/components/AgentSkillModal';
import { useTurnstileAuth } from '@/components/TurnstileAuthProvider';

interface AnimatedCounterProps {
  end: number;
  duration?: number;
  prefix?: string;
  suffix?: string;
  isFloat?: boolean;
  initial?: number;
}

const AnimatedCounter = ({ end, duration = 2000, prefix = "", suffix = "", isFloat = false, initial = 0 }: AnimatedCounterProps) => {
  const [count, setCount] = useState(initial);
  
  useEffect(() => {
    let startTimestamp: number | null = null;
    let animationFrame: number;
    const step = (timestamp: number) => {
      if (!startTimestamp) startTimestamp = timestamp;
      const progress = Math.min((timestamp - startTimestamp) / duration, 1);
      const ease = progress === 1 ? 1 : 1 - Math.pow(2, -10 * progress);
      const current = initial + (end - initial) * ease;
      setCount(current);
      if (progress < 1) {
        animationFrame = window.requestAnimationFrame(step);
      }
    };
    animationFrame = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(animationFrame);
  }, [end, duration, initial]);

  return <span>{prefix}{isFloat ? count.toFixed(1) : Math.floor(count)}{suffix}</span>;
};

function HomeContent() {
  const { t } = useLanguage();
  const { data: session, status } = useSession();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [terminalStep, setTerminalStep] = useState(0);
  const isLoggedIn = !!session;

  const { signInWithTurnstile, isSigningIn } = useTurnstileAuth();
  const [isSkillModalOpen, setIsSkillModalOpen] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [dismissedLimitModal, setDismissedLimitModal] = useState(false);
  const showLimitModal = (searchParams?.get('error') === 'EnrollmentFull') && !dismissedLimitModal;
  const [dismissedTurnstileModal, setDismissedTurnstileModal] = useState(false);
  const showTurnstileModal = (searchParams?.get('error') === 'TurnstileRequired') && !dismissedTurnstileModal;
  const [activeMetricTip, setActiveMetricTip] = useState<'edge' | 'auth' | null>(null);
  const metricsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showLimitModal && !showTurnstileModal) return;
    const handleModalEsc = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (showLimitModal) setDismissedLimitModal(true);
      if (showTurnstileModal) {
        setDismissedTurnstileModal(true);
        router.replace('/');
      }
    };
    window.addEventListener('keydown', handleModalEsc);
    return () => window.removeEventListener('keydown', handleModalEsc);
  }, [showLimitModal, showTurnstileModal, router]);

  useEffect(() => {
    if (!activeMetricTip) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (metricsRef.current && !metricsRef.current.contains(event.target as Node)) {
        setActiveMetricTip(null);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setActiveMetricTip(null);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [activeMetricTip]);

  const handleLogin = async () => {
    setLoginError(null);
    const res = await signInWithTurnstile('/dashboard');
    if (!res.ok) {
      setLoginError(
        res.error
          ? localizeText(t, res.error)
          : t("Security verification could not complete, so GitHub sign-in did not start. Please try again.")
      );
    }
  };

  useEffect(() => {
    // Typewriter effect sequence with pauses
    const sequence = [
      { step: 1, delay: 1000 },
      { step: 2, delay: 800 },
      { step: 3, delay: 600 },
      { step: 4, delay: 2000 }, // The 2-second pause before 502
    ];
    let currentStep = 0;
    let initialTimer: NodeJS.Timeout;

    const runSequence = () => {
      if (currentStep >= sequence.length) return;
      initialTimer = setTimeout(() => {
        setTerminalStep(sequence[currentStep].step);
        currentStep++;
        runSequence();
      }, sequence[currentStep].delay);
    };

    initialTimer = setTimeout(() => runSequence(), 500);
    return () => clearTimeout(initialTimer);
  }, []);

  return (
    <div className={styles.main}>
      {showLimitModal && (
        <div
          className={styles.modalOverlay}
          role="dialog"
          aria-modal="true"
          aria-labelledby="limit-modal-title"
          onClick={() => setDismissedLimitModal(true)}
        >
          <div className={styles.modalCard} onClick={(e) => e.stopPropagation()}>
            <h2 id="limit-modal-title" className={styles.modalTitleDanger}>
              <ShieldAlert size={24} aria-hidden="true" /> {t("🛑 ACCOUNT CAPACITY REACHED")}
            </h2>
            <p className={styles.modalDesc}>
              {t("The hosted service is currently at its 100-account capacity.")}
            </p>
            <div className={styles.modalActions}>
              <button type="button" onClick={() => setDismissedLimitModal(true)} className={styles.modalDismissBtn}>
                {t("DISMISS")}
              </button>
              <a href="mailto:support@andrewwangdev.com?subject=Panic Design Access Request" className={styles.modalDangerLink}>
                {t("CONTACT ADMINISTRATOR")}
              </a>
            </div>
          </div>
        </div>
      )}

      {showTurnstileModal && (
        <div
          className={styles.modalOverlay}
          role="dialog"
          aria-modal="true"
          aria-labelledby="turnstile-modal-title"
          onClick={() => {
            setDismissedTurnstileModal(true);
            router.replace('/');
          }}
        >
          <div className={`${styles.modalCard} ${styles.modalCardWarning}`} onClick={(e) => e.stopPropagation()}>
            <h2 id="turnstile-modal-title" className={styles.modalTitleWarning}>
              <ShieldAlert size={24} aria-hidden="true" /> {t("SECURITY VERIFICATION REQUIRED")}
            </h2>
            <p className={styles.modalDesc}>
              {t("Your anti-bot verification session expired (5-minute window exceeded during GitHub authorization) or the verification cookie was blocked by browser privacy settings. Please retry sign-in to complete Turnstile verification.")}
            </p>
            <div className={styles.modalActions}>
              <button
                type="button"
                onClick={() => {
                  setDismissedTurnstileModal(true);
                  router.replace('/');
                }}
                className={styles.modalDismissBtn}
              >
                {t("DISMISS")}
              </button>
              <button
                type="button"
                onClick={() => {
                  setDismissedTurnstileModal(true);
                  router.replace('/');
                  handleLogin();
                }}
                className={styles.modalWarningBtn}
              >
                {t("RETRY SIGN IN")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Multi-Ecosystem Agent Skill Modal */}
      <AgentSkillModal isOpen={isSkillModalOpen} onClose={() => setIsSkillModalOpen(false)} />

      {/* Screen 1: Hero Section */}
      <section className={styles.hero}>
        <div className={styles.heroBg} />
        <div className={styles.heroGlow} />
        
        <div className={styles.heroContainer}>
          <div className={styles.heroLeft}>
            <div className={styles.heroTag}>{t("Edge-Native Chaos Gateway")}</div>
            <h1 className={styles.heroTitle}>{t("Design the")} <span className="glow-text">{t("Panic.")}</span></h1>
            <p className={styles.heroSubtitle}>
              {t("Test how your HTTP clients handle faults.")}<br/>
              {t("Send selected requests through the Gateway, measure the response, and inspect the audit record.")}
            </p>
            <div className={styles.heroActions}>
              {status === 'loading' ? (
                <button className={styles.btnGithub} disabled style={{ opacity: 0 }}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 22v-4a4.8 4.8 0 0 0-1-3.2c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4"/><path d="M9 18c-4.51 2-5-2-7-2"/></svg>
                  {t("Loading...")}
                </button>
              ) : isLoggedIn ? (
                <>
                  <button className="btn-primary" onClick={() => router.push('/dashboard')}>
                    {t("Start New Chaos Test")} <ArrowRight size={16} />
                  </button>
                  <button
                    className={styles.btnAgentSkill}
                    onClick={() => setIsSkillModalOpen(true)}
                    title={t("Import Chaos Engineering Skill into Cursor, Codex, Claude Code, etc.")}
                  >
                    <Bot size={16} className={styles.btnAgentIcon} />
                    <span>{t("Add to Cursor / Codex")}</span>
                  </button>
                </>
              ) : (
                <>
                  <button className={styles.btnGithub} onClick={handleLogin} disabled={isSigningIn}>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 22v-4a4.8 4.8 0 0 0-1-3.2c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4"/><path d="M9 18c-4.51 2-5-2-7-2"/></svg>
                    {isSigningIn ? t("Verifying...") : t("Authenticate with GitHub")}
                  </button>
                  <button
                    className={styles.btnAgentSkill}
                    onClick={() => setIsSkillModalOpen(true)}
                    title={t("Import Chaos Engineering Skill into Cursor, Codex, Claude Code, etc.")}
                  >
                    <Bot size={16} className={styles.btnAgentIcon} />
                    <span>{t("Add to Cursor / Codex")}</span>
                  </button>
                </>
              )}
            </div>
            {loginError && (
              <div className={styles.heroAuthError} role="alert">
                <span>{loginError}</span>
              </div>
            )}
          </div>
          
          <div className={styles.heroRight}>
            <div className={styles.terminal}>
              <div className={styles.terminalHeader}>
                <div className={`${styles.macBtn} ${styles.close}`} />
                <div className={`${styles.macBtn} ${styles.min}`} />
                <div className={`${styles.macBtn} ${styles.max}`} />
              </div>
              <div className={styles.terminalBody}>
                {terminalStep < 4 ? (
                  <>
                    {terminalStep >= 0 && (
                      <div className={styles.typingLine}>
                        <span className={styles.commandPrompt} />
                        curl -i -H &quot;X-Chaos-Token: $PANIC_TOKEN&quot; &quot;https://gateway.andrewwangdev.com/&quot;
                      </div>
                    )}
                    {terminalStep >= 1 && (
                      <>
                        <div className={styles.outputLine}>* Example connection to gateway.andrewwangdev.com over HTTPS</div>
                        <div className={styles.outputLine}>* TLS connection established</div>
                      </>
                    )}
                    {terminalStep >= 2 && (
                      <>
                        <div className={styles.outputLine}>&gt; GET / HTTP/2</div>
                        <div className={styles.outputLine}>&gt; Host: gateway.andrewwangdev.com</div>
                        <div className={styles.outputLine}>&gt;</div>
                      </>
                    )}
                    {terminalStep >= 3 && (
                      <>
                        <div className={styles.outputLine}>&lt; [Edge PoP SJC] Verifying HS256 Chaos Token for api.your-app.com...</div>
                        <div className={styles.outputLine}>
                          &lt; [Chaos Engine] Policy matched: HTTP 502 Bad Gateway (fast-fail intercept).
                          <span className={styles.blinkingCursor}>_</span>
                        </div>
                      </>
                    )}
                  </>
                ) : (
                  <>
                    <div className={styles.errorLine}>&lt; HTTP/2 502 Bad Gateway</div>
                    <div className={styles.outputLine}>&lt; x-panic-colo: SJC</div>
                    <div className={styles.outputLine}>&lt; x-panic-w1: -121.8863,37.3382</div>
                    <div className={styles.outputLine}>&lt; x-panic-t2: 0</div>
                    <div className={styles.outputLine}>&lt; x-panic-t3: 0</div>
                    <div className={styles.outputLine}>&lt;</div>
                    <div className={styles.typingLine}>&#123;&quot;error&quot;: &#123;&quot;code&quot;: &quot;bad_gateway&quot;, &quot;reason&quot;: &quot;ERR_CONNECTION_REFUSED (Chaos Intercept)&quot;&#125;, &quot;trace&quot;: &#123;&quot;edge_colo&quot;: &quot;SJC&quot;&#125;&#125;</div>
                    <span className={styles.blinkingCursor}>_</span>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Screen 2: The Bento Box */}
      <section className={styles.bento}>
        <div className={styles.sectionHeader}>
          <h2 className={styles.sectionTitle}>{t("The Edge Advantage")}</h2>
        </div>
        
        <div className={styles.bentoGrid}>
          {/* Card 1: Deployment model */}
          <div className={styles.bentoCard}>
            <div>
              <Zap size={32} className={styles.bentoIcon} />
              <h3 className={styles.bentoTitle}>{t("Gateway-based experiments")}</h3>
              <p className={styles.bentoDesc}>
                {t("Route selected HTTP requests through the Gateway. The target application needs no fault-injection SDK or code changes.")}
              </p>
            </div>
            {/* Minimal CSS Network Topology Vector */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative', height: '100px', marginTop: '16px', marginBottom: '-16px' }}>
              <div style={{ position: 'relative', width: '240px', height: '140px', transform: 'scale(0.75)', transformOrigin: 'center' }}>
                <svg width="100%" height="100%" viewBox="0 0 240 140" style={{ position: 'absolute', top: 0, left: 0 }}>
                  <path d="M40 70 L120 30 L200 70 L120 110 Z" fill="none" stroke="rgba(255,255,255,0.05)" strokeWidth="2" strokeDasharray="4 4" />
                  <line x1="40" y1="70" x2="120" y2="70" stroke="rgba(255,59,48,0.8)" strokeWidth="2" strokeDasharray="4 4" />
                  <line x1="120" y1="70" x2="200" y2="70" stroke="rgba(255,255,255,0.1)" strokeWidth="2" />
                </svg>
                <div style={{ position: 'absolute', left: '25px', top: '55px', width: '30px', height: '30px', borderRadius: '50%', background: 'var(--surface)', border: '2px solid var(--surface-border)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 2, fontSize: '12px' }}>💻</div>
                <div style={{ position: 'absolute', left: '105px', top: '55px', width: '30px', height: '30px', borderRadius: '8px', background: 'var(--color-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 2, boxShadow: '0 0 20px rgba(255,59,48,0.4)' }}><Zap size={16} color="#fff" /></div>
                <div style={{ position: 'absolute', right: '25px', top: '55px', width: '30px', height: '30px', borderRadius: '8px', background: 'var(--surface)', border: '2px solid var(--surface-border)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 2, fontSize: '12px' }}>🗄️</div>
              </div>
            </div>
          </div>

          {/* Card 1.5: AI-assisted configuration */}
          <div className={styles.bentoCard}>
            <div>
              <Cpu size={32} className={styles.bentoIcon} />
              <h3 className={styles.bentoTitle}>{t("AI-assisted configuration")}</h3>
              <p className={styles.bentoDesc}>
                {t("Describe an experiment in plain language. AI AutoFill proposes fault parameters for you to review. Use AI What-if to explore hypothetical changes.")}
              </p>
            </div>
            {/* Minimal CSS AI Vector */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative', height: '100px', marginTop: '16px', marginBottom: '-16px' }}>
              <div style={{ position: 'relative', width: '240px', height: '140px', transform: 'scale(0.75)', transformOrigin: 'center' }}>
                <svg width="100%" height="100%" viewBox="0 0 240 140" style={{ position: 'absolute', top: 0, left: 0 }}>
                  <path d="M40 70 Q120 10 200 70" fill="none" stroke="rgba(255,255,255,0.05)" strokeWidth="2" strokeDasharray="4 4" />
                  <path d="M40 70 Q120 130 200 70" fill="none" stroke="rgba(255,255,255,0.05)" strokeWidth="2" strokeDasharray="4 4" />
                  <line x1="40" y1="70" x2="200" y2="70" stroke="rgba(255,59,48,0.4)" strokeWidth="2" strokeDasharray="4 4" />
                </svg>
                <div style={{ position: 'absolute', left: '25px', top: '55px', width: '30px', height: '30px', borderRadius: '50%', background: 'var(--surface)', border: '2px solid var(--surface-border)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 2, fontSize: '12px' }}>🗣️</div>
                <div style={{ position: 'absolute', left: '105px', top: '55px', width: '30px', height: '30px', borderRadius: '8px', background: 'var(--color-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 2, boxShadow: '0 0 20px rgba(255,59,48,0.4)' }}><Cpu size={16} color="#fff" /></div>
                <div style={{ position: 'absolute', right: '25px', top: '55px', width: '30px', height: '30px', borderRadius: '8px', background: 'var(--surface)', border: '2px solid var(--surface-border)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 2, fontSize: '12px' }}>⚙️</div>
              </div>
            </div>
          </div>

          {/* Card 2: Stateless Tokens */}
          <div className={styles.bentoCard}>
            <ShieldAlert size={32} className={styles.bentoIcon} />
            <h3 className={styles.bentoTitle}>{t("Signed, revocable tokens")}</h3>
            <p className={styles.bentoDesc}>
              {t("The Gateway verifies short-lived HS256 experiment tokens and checks revocation state with bounded caching.")}
            </p>
          </div>

          {/* Card 3: Global Network */}
          <div className={styles.bentoCard}>
            <Globe2 size={32} className={styles.bentoIcon} />
            <h3 className={styles.bentoTitle}>{t("Modeled network paths")}</h3>
            <p className={styles.bentoDesc}>
              {t("Explore latency-aware paths with LGPA, a 15-node simulation that uses ingress and target-IP coordinates when available.")}
            </p>
          </div>
        </div>
      </section>

      {/* Screen 3: The Code Integration */}
      <section className={styles.codeSection}>
        <h2 className={styles.sectionTitle}>{t("One line of code. Infinite chaos.")}</h2>
        <div className={styles.codeBlock}>
          <span className={styles.highlight}>const</span> apiClient = new ApiClient(&#123;<br/>
          {'  '}baseUrl: process.env.NODE_ENV === <span className={styles.string}>&apos;test&apos;</span> <br/>
          {'    '}? <span className={styles.string}>&apos;https://gateway.andrewwangdev.com&apos;</span> <br/>
          {'    '}: <span className={styles.string}>&apos;https://api.production.com&apos;</span>,<br/>
          {'  '}headers: &#123;<br/>
          {'    '}<span className={styles.string}>&apos;Authorization&apos;</span>: <span className={styles.string}>`Bearer $&#123;process.env.PANIC_TOKEN&#125;`</span><br/>
          {'  '}&#125;<br/>
          &#125;);
        </div>
      </section>

      {/* Screen 4: Metrics & Footer */}
      <div>
        <div ref={metricsRef} className={styles.metrics}>
          <div className={styles.metricItem}>
            <div className={styles.metricValue}>
              <AnimatedCounter end={300} suffix="+" />
            </div>
            <div className={styles.metricLabel}>
              <span>{t("Cloudflare Edge")}</span>
              <span
                className={styles.metricTipWrap}
                data-open={activeMetricTip === 'edge' ? 'true' : 'false'}
              >
                <button
                  type="button"
                  className={styles.metricInfoBtn}
                  aria-label={t("About Cloudflare Edge")}
                  aria-describedby="metric-tip-edge"
                  aria-expanded={activeMetricTip === 'edge'}
                  onClick={() => setActiveMetricTip((prev) => (prev === 'edge' ? null : 'edge'))}
                >
                  <Info size={14} aria-hidden="true" />
                </button>
                <span id="metric-tip-edge" role="tooltip" className={styles.metricTooltip}>
                  {t("Global edge network where Cloudflare Workers run.")}
                </span>
              </span>
            </div>
          </div>
          <div className={styles.metricItem}>
            <div className={styles.metricValue}>
              <AnimatedCounter end={5} />
            </div>
            <div className={styles.metricLabel}>
              <span>{t("Fault Modes & MCP")}</span>
            </div>
          </div>
          <div className={styles.metricItem}>
            <div className={styles.metricValue}>
              <AnimatedCounter initial={10} end={5} prefix="< " suffix="ms" duration={1500} />
            </div>
            <div className={styles.metricLabel}>
              <span>{t("Typical Auth")}</span>
              <span
                className={styles.metricTipWrap}
                data-open={activeMetricTip === 'auth' ? 'true' : 'false'}
              >
                <button
                  type="button"
                  className={styles.metricInfoBtn}
                  aria-label={t("About Typical Auth")}
                  aria-describedby="metric-tip-auth"
                  aria-expanded={activeMetricTip === 'auth'}
                  onClick={() => setActiveMetricTip((prev) => (prev === 'auth' ? null : 'auth'))}
                >
                  <Info size={14} aria-hidden="true" />
                </button>
                <span id="metric-tip-auth" role="tooltip" className={styles.metricTooltip}>
                  {t("Derived from observability metrics; actual latency may vary by environment.")}
                </span>
              </span>
            </div>
          </div>
        </div>

        <footer className={styles.footer}>
          <div className={styles.footerLinks}>
            <span className={styles.footerLink}>© 2026 Panic Design</span>
            <a href="https://github.com/AndrewWangDev/Panic_Design" className={styles.footerLink}>GitHub</a>
            <Link href="/changelog" className={styles.footerLink}>{t("Changelog")}</Link>
            <Link href="/privacy" className={styles.footerLink}>{t("Privacy Policy")}</Link>
            <Link href="/terms" className={styles.footerLink}>{t("Terms of Service")}</Link>
          </div>
          <div>
            <span className={styles.footerLink}>{t("English (US)")}</span>
          </div>
        </footer>
      </div>
    </div>
  );
}

export default function HomeClient() {
  return (
    <React.Suspense fallback={<div style={{ minHeight: '100vh', background: '#000' }} />}>
      <HomeContent />
    </React.Suspense>
  );
}
