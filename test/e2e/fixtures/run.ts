import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** One ID per Playwright run. Every row the suite creates carries it, so teardown deletes exactly those rows. */
const FILE = join(__dirname, '..', '.run.json');

export function newRunId(): string {
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  writeFileSync(FILE, JSON.stringify({ id, startedAt: new Date().toISOString() }));
  return id;
}

export function runId(): string {
  if (!existsSync(FILE)) throw new Error('No run ID: global-setup did not run');
  return (JSON.parse(readFileSync(FILE, 'utf8')) as { id: string }).id;
}

/** Emails created by the suite: `qa-e2e.<runId>.<label>.<n>@example.test` (example.test never delivers). */
// Random suffix, not a counter: Playwright restarts the worker after a failure, which would reset a counter.
const rand = () => Math.random().toString(36).slice(2, 8);
export const runEmail = (label: string) => `qa-e2e.${runId()}.${label}.${rand()}@example.test`;
export const RUN_EMAIL_PREFIX = (id: string) => `qa-e2e.${id}.`;
/** Canary token that the leak scanner looks for. */
export const canary = (kind: string) => `QACANARY-${kind}-${runId()}-${rand()}`;
