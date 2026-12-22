"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { signIn } from 'next-auth/react';
import type { TurnstileInstance } from '@marsidev/react-turnstile';
import { getTurnstileSiteKey } from '@/lib/turnstileConfig';
import { createTurnstileController } from '@/lib/turnstileController';

const Turnstile = dynamic(
  () => import('@marsidev/react-turnstile').then((mod) => mod.Turnstile),
  { ssr: false }
);

interface TurnstileAuthContextValue {
  siteKey: string;
  isSigningIn: boolean;
  loginError: string | null;
  clearLoginError: () => void;
  requestTurnstileToken: () => Promise<string>;
  signInWithTurnstile: (callbackUrl?: string) => Promise<{ ok: boolean; error?: string }>;
}

const TurnstileAuthContext = createContext<TurnstileAuthContextValue | null>(null);

export function TurnstileAuthProvider({ children }: { children: React.ReactNode }) {
  const siteKey = getTurnstileSiteKey();
  const turnstileRef = useRef<TurnstileInstance | null>(null);
  const [showWidget, setShowWidget] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  const controllerRef = useRef<ReturnType<typeof createTurnstileController> | null>(null);

  useEffect(() => {
    const ctrl = createTurnstileController({
      execute: () => {
        if (!turnstileRef.current) return false;
        turnstileRef.current.execute();
        return true;
      },
      reset: () => {
        turnstileRef.current?.reset();
      }
    });
    controllerRef.current = ctrl;
    const timer = setTimeout(() => setShowWidget(true), 400);
    return () => {
      clearTimeout(timer);
      ctrl.dispose();
      if (controllerRef.current === ctrl) {
        controllerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        setIsSigningIn(false);
      }
    };
    window.addEventListener('pageshow', handlePageShow);
    return () => window.removeEventListener('pageshow', handlePageShow);
  }, []);

  const requestTurnstileToken = useCallback((): Promise<string> => {
    if (!siteKey) {
      return Promise.reject(new Error('Security verification is not configured (missing NEXT_PUBLIC_TURNSTILE_SITE_KEY).'));
    }
    if (!controllerRef.current) {
      return Promise.reject(new Error('Security component unavailable'));
    }
    return controllerRef.current.requestToken();
  }, [siteKey]);

  const signInWithTurnstile = useCallback(
    async (callbackUrl: string = '/dashboard'): Promise<{ ok: boolean; error?: string }> => {
      if (isSigningIn) return { ok: false, error: 'Sign-in already in progress.' };
      setLoginError(null);
      setIsSigningIn(true);

      try {
        let token: string | null = null;
        try {
          token = await requestTurnstileToken();
        } catch (err) {
          if (process.env.NODE_ENV === 'development') {
            await signIn('github', { callbackUrl });
            return { ok: true };
          }
          const message = err instanceof Error ? err.message : 'Security verification failed. Please retry.';
          setLoginError(message);
          setIsSigningIn(false);
          return { ok: false, error: message };
        }

        const res = await fetch('/api/turnstile', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token })
        });
        const data = (await res.json()) as { success?: boolean; error?: string };
        if (!res.ok || !data.success) {
          const message = data.error || 'Security verification failed. Please try again.';
          setLoginError(message);
          setIsSigningIn(false);
          return { ok: false, error: message };
        }

        await signIn('github', { callbackUrl });
        return { ok: true };
      } catch {
        const message = 'Security verification error. Please check your connection and retry.';
        setLoginError(message);
        setIsSigningIn(false);
        return { ok: false, error: message };
      }
    },
    [isSigningIn, requestTurnstileToken]
  );

  const clearLoginError = useCallback(() => setLoginError(null), []);

  const value = useMemo<TurnstileAuthContextValue>(
    () => ({
      siteKey,
      isSigningIn,
      loginError,
      clearLoginError,
      requestTurnstileToken,
      signInWithTurnstile
    }),
    [siteKey, isSigningIn, loginError, clearLoginError, requestTurnstileToken, signInWithTurnstile]
  );

  return (
    <TurnstileAuthContext.Provider value={value}>
      {children}
      {showWidget && siteKey && (
        <div aria-hidden="true" style={{ position: 'fixed', width: 0, height: 0, overflow: 'hidden', pointerEvents: 'none' }}>
          <Turnstile
            ref={turnstileRef}
            siteKey={siteKey}
            onSuccess={(token) => controllerRef.current?.handleSuccess(token)}
            onExpire={() => controllerRef.current?.handleExpire()}
            onError={() => controllerRef.current?.handleError('Turnstile challenge failed')}
            options={{ theme: 'auto', size: 'invisible', execution: 'execute' }}
          />
        </div>
      )}
    </TurnstileAuthContext.Provider>
  );
}

export function useTurnstileAuth(): TurnstileAuthContextValue {
  const ctx = useContext(TurnstileAuthContext);
  if (!ctx) {
    throw new Error('useTurnstileAuth must be used inside TurnstileAuthProvider');
  }
  return ctx;
}
