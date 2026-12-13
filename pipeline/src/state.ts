import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CategoryPlan, PlannedRow } from './matrix';

/**
 * SEED-1 resume: everything a run needs to continue after a crash lives in `<runDir>/state.json`, written
 * atomically after every row. Expanded scenes are cached so a resume never pays for them twice.
 */
export type RowStatus = 'pending' | 'done' | 'skipped' | 'rejected' | 'failed';

export interface RowState extends PlannedRow {
  status: RowStatus;
  attempts: number;
  designId?: string;
  slug?: string;
  reason?: string;
  /** Per-candidate outcomes, for the run report. */
  candidates?: Array<{ provider: string; model: string; passed: boolean; reasons: string[] }>;
}

export interface RunOptions {
  collections: string[];
  categories: string[] | null;
  target: number | null;
  publish: 'auto' | 'review' | 'publish';
  /** IMAGE_GENERATOR_DRIVER at run time (mock | higgsfield | together | fallback). */
  generator: 'mock' | 'higgsfield' | 'together' | 'fallback';
  costCapCents: number;
  candidatesPerRow: number;
  maxRows: number | null;
}

export interface RunState {
  runId: string;
  scope: string;
  createdAt: string;
  updatedAt: string;
  status: 'running' | 'completed' | 'stopped' | 'failed';
  stopReason?: string;
  options: RunOptions;
  plans: CategoryPlan[];
  scenes: Record<string, string[]>;
  droppedScenes: Array<{ category: string; scene: string; reason: string }>;
  rows: RowState[];
  cost: { llmMicros: number; imageMicrosByProvider: Record<string, number> };
  excludedProviders: Array<{ collection: string; provider: string; reason: string }>;
}

export class StateStore {
  constructor(readonly baseDir: string) {}

  dir(runId: string): string {
    return join(this.baseDir, runId);
  }

  exists(runId: string): boolean {
    return existsSync(join(this.dir(runId), 'state.json'));
  }

  load(runId: string): RunState {
    return JSON.parse(readFileSync(join(this.dir(runId), 'state.json'), 'utf8')) as RunState;
  }

  save(state: RunState): void {
    const dir = this.dir(state.runId);
    mkdirSync(dir, { recursive: true });
    state.updatedAt = new Date().toISOString();
    const tmp = join(dir, 'state.json.tmp');
    writeFileSync(tmp, JSON.stringify(state, null, 2));
    renameSync(tmp, join(dir, 'state.json'));
  }

  writeFile(runId: string, name: string, body: string): string {
    const dir = this.dir(runId);
    mkdirSync(dir, { recursive: true });
    const p = join(dir, name);
    writeFileSync(p, body);
    return p;
  }
}

export function costMicros(state: RunState): number {
  return state.cost.llmMicros + Object.values(state.cost.imageMicrosByProvider).reduce((a, b) => a + b, 0);
}
