'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowRight, Lock, Sparkles, X } from 'lucide-react';
import { useLanguage } from '@/components/LanguageProvider';
import { localizeText, type MessageKey } from '@/lib/i18n';
import { describeAiFormChanges, resolveAiFormSuggestion, type AiFormState, type AiFormSuggestion } from './ai-form';
import styles from './dashboard.module.css';

const examples = [
  'Set base latency to 200 ms and packet loss to 5%. Keep the other compatible settings.',
  'Set packet loss to 5%.',
  'Set the token lifetime to 15 minutes.',
] as const satisfies readonly MessageKey[];

interface AiFormResult {
  status?: 'success' | 'warning' | 'error';
  error?: string;
  error_message?: string;
  conflict_reason?: string;
  resolution?: string;
  data?: AiFormSuggestion | null;
}

export default function AiFormEditor({ currentFormState, isLoggedIn, onApply, onClose, onRequireAuth, requestTurnstileToken, loadingLabel }: {
  currentFormState: AiFormState;
  isLoggedIn: boolean;
  onApply: (state: AiFormState) => void;
  onClose: () => void;
  onRequireAuth: () => void;
  requestTurnstileToken: () => Promise<string>;
  loadingLabel: ReactNode;
}) {
  const { language, t } = useLanguage();
  const [draft, setDraft] = useState<string | { preset: MessageKey }>('');
  const [stage, setStage] = useState<'idle' | 'checking' | 'loading'>('idle');
  const [result, setResult] = useState<AiFormResult | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef<AbortController | null>(null);

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => {
      element.close();
      pending.current?.abort();
    };
  }, []);

  const instruction = typeof draft === 'string' ? draft : t(draft.preset);
  const busy = stage !== 'idle';
  const proposal = result?.status !== 'error' && result?.data
    ? resolveAiFormSuggestion(currentFormState, result.data)
    : null;
  const changes = proposal ? describeAiFormChanges(currentFormState, proposal, t) : [];

  async function submit() {
    if (!instruction.trim() || pending.current) return;
    if (!isLoggedIn) {
      onRequireAuth();
      return;
    }
    const controller = new AbortController();
    pending.current = controller;
    setResult(null);
    let timedOut = false;
    let requestTimeoutId: ReturnType<typeof setTimeout> | null = null;
    try {
      let turnstileToken: string | null = null;
      if (process.env.NODE_ENV !== 'development') {
        setStage('checking');
        try {
          turnstileToken = await requestTurnstileToken();
        } catch {
          if (!controller.signal.aborted) setResult({ status: 'error', error_message: 'Security verification failed. Please try again.' });
          return;
        }
      }
      if (controller.signal.aborted) return;
      setStage('loading');
      requestTimeoutId = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, 30_000);
      const response = await fetch('/api/aiops/autofill', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept-Language': language },
        body: JSON.stringify({ instruction, currentFormState, turnstileToken }),
        signal: controller.signal,
      });
      if (response.status === 401) {
        if (!controller.signal.aborted) onRequireAuth();
        return;
      }
      const data: AiFormResult | null = await response.json().catch(() => null);
      if (controller.signal.aborted) return;
      if (!response.ok) {
        setResult({
          status: 'error',
          error_message: data?.error_message || data?.error || `HTTP ${response.status}`,
          data: null,
        });
        return;
      }
      setResult(data?.status ? data : { status: 'error', error_message: data?.error || 'Failed to parse AI output structure.', data: null });
    } catch {
      if (timedOut) {
        setResult({ status: 'error', error_message: 'AI request timed out. Please try again.', data: null });
      } else if (!controller.signal.aborted) {
        setResult({ status: 'error', error_message: 'Network error occurred.', data: null });
      }
    } finally {
      if (requestTimeoutId) clearTimeout(requestTimeoutId);
      if (pending.current === controller) {
        pending.current = null;
        setStage('idle');
      }
    }
  }

  function apply() {
    if (!proposal || changes.length === 0) return;
    onApply(proposal);
    onClose();
  }

  return (
    <dialog ref={dialog} className={styles.aiEditor} aria-labelledby="ai-editor-title" onCancel={onClose}>
      <header className={styles.aiEditorHeader}>
        <div>
          <h2 id="ai-editor-title"><Sparkles size={20} aria-hidden="true" />{t('AI-assisted editing')}</h2>
          <p>{t('Describe what you want to change, preview the AI-generated proposal, and apply it to your current form.')}</p>
        </div>
        <button type="button" className={styles.aiEditorClose} aria-label={t('Close')} onClick={onClose}><X size={20} /></button>
      </header>
      <form onSubmit={event => { event.preventDefault(); void submit(); }}>
        <div className={styles.aiEditorBody}>
          <label htmlFor="ai-form-instruction">{t('Change request')}</label>
          <textarea
            id="ai-form-instruction"
            className={styles.aiModalTextarea}
            placeholder={t('E.g., Change base latency to 200 ms and keep the other settings.')}
            value={instruction}
            onChange={event => { setDraft(event.target.value); setResult(null); }}
            disabled={busy}
            maxLength={2000}
          />
          <div className={styles.aiEditorExamples} role="group" aria-label={t('Example instructions')}>
            {examples.map(preset => (
              <button key={preset} type="button" disabled={busy} onClick={() => { setDraft({ preset }); setResult(null); }}>
                {t(preset)}
              </button>
            ))}
          </div>
          {busy && (
            <div className={styles.aiEditorStatus} role="status">
              {stage === 'checking' ? (
                <><Lock size={16} aria-hidden="true" />{t('Verifying Security Clearance...')}</>
              ) : (
                <><span className={styles.spinner} aria-hidden="true" />{loadingLabel}</>
              )}
            </div>
          )}
          {result?.status === 'error' && (
            <p className={styles.aiEditorNotice} role="alert">
              <strong>{t('Could not generate a change proposal')}</strong>
              <span>{localizeText(t, result.error_message ?? 'No settings proposed.')}</span>
            </p>
          )}
          {result?.status === 'warning' && (
            <p className={styles.aiEditorNotice} role="status">
              {result.conflict_reason && <strong>{result.conflict_reason}</strong>}
              {result.resolution && <span>{result.resolution}</span>}
            </p>
          )}
          {proposal && (
            <section aria-labelledby="ai-form-preview" className={styles.aiEditorPreview}>
              <h3 id="ai-form-preview">{t('Change preview')}</h3>
              {changes.length === 0 ? <p>{t('No form values would change.')}</p> : (
                <table>
                  <thead><tr><th scope="col">{t('Field')}</th><th scope="col">{t('Current')}</th><th scope="col">{t('After')}</th></tr></thead>
                  <tbody>
                    {changes.map(({ label, previous, value }) => (
                      <tr key={label}><th scope="row">{t(label)}</th><td>{previous}</td><td>{value}</td></tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          )}
        </div>
        <footer className={styles.aiEditorFooter}>
          <button type="submit" disabled={busy || !instruction.trim()} className={styles.aiEditorSecondary}>
            {result ? t('Regenerate change proposal') : t('Generate change proposal')}
          </button>
          {proposal && <button type="button" disabled={changes.length === 0} className={styles.aiEditorApply} onClick={apply}>
            {t('Apply changes')}<ArrowRight size={16} aria-hidden="true" />
          </button>}
        </footer>
      </form>
    </dialog>
  );
}
