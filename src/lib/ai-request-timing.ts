import { NextResponse } from 'next/server';

type Stage = 'origin' | 'session' | 'account' | 'request' | 'siteverify'
  | 'quota' | 'prompt' | 'inference' | 'decode' | 'validate' | 'refund' | 'response';

export function startAiRequestTiming() {
  const startedAt = performance.now();
  const entries: string[] = [];
  let stage: Stage = 'origin';
  let stageStartedAt = startedAt;

  function start(next: Stage) {
    const now = performance.now();
    entries.push(`${stage};dur=${(now - stageStartedAt).toFixed(2)}`);
    stage = next;
    stageStartedAt = now;
  }

  return {
    start,
    json(body: unknown, init?: ResponseInit) {
      start('response');
      const response = NextResponse.json(body, init);
      const finishedAt = performance.now();
      entries.push(`response;dur=${(finishedAt - stageStartedAt).toFixed(2)}`);
      entries.push(`total;dur=${(finishedAt - startedAt).toFixed(2)}`);
      response.headers.set('Server-Timing', entries.join(', '));
      return response;
    },
  };
}
