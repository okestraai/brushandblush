import type { AgeBand, DesignRating, ReviewQueueItem } from '@bb/contracts';

/**
 * Pure review-queue logic for the admin console (docs/design/admin.md §2). Kept free of React so it is unit-tested.
 */

/** Reject reasons (admin.md §2.3, MOD-4). "Other" needs a note. */
export const REJECT_REASONS = [
  'Likeness of a real person',
  'Copyrighted character, logo or artwork',
  'Anatomy errors',
  'Lines not printable (gaps, too thin, specks)',
  'Not suitable for kids',
  'Off-brief / duplicate',
  'Other',
] as const;
export type RejectReason = (typeof REJECT_REASONS)[number];

export function rejectNote(reason: RejectReason, note: string): { ok: true; note: string } | { ok: false; error: string } {
  const extra = note.trim();
  if (reason === 'Other' && !extra) return { ok: false, error: 'Add a note for "Other"' };
  return { ok: true, note: extra ? `${reason}: ${extra}` : reason };
}

/** `1`-`4` in the detail panel (admin.md §2.2). */
export const RATING_KEYS: Record<string, { rating: DesignRating; ageBand: AgeBand | null; label: string }> = {
  '1': { rating: 'general', ageBand: null, label: 'General' },
  '2': { rating: 'kids', ageBand: 'age_3_5', label: 'Kids 3–5' },
  '3': { rating: 'kids', ageBand: 'age_6_8', label: 'Kids 6–8' },
  '4': { rating: 'kids', ageBand: 'age_9_12', label: 'Kids 9–12' },
};

export function ratingLabel(rating: DesignRating, ageBand: AgeBand | null): string {
  if (rating === 'general') return 'General';
  if (rating === 'kids') return Object.values(RATING_KEYS).find((r) => r.ageBand === ageBand)?.label ?? 'Kids';
  return 'Adult (not allowed)';
}

/** Checks result as words, never an icon alone ("Passed" / "2 flags"). */
export function checksSummary(item: Pick<ReviewQueueItem, 'checksPassed' | 'checks'>): { tone: 'success' | 'warning'; text: string } {
  if (item.checksPassed) return { tone: 'success', text: 'Passed' };
  const reasons = flagReasons(item.checks);
  const n = Math.max(1, reasons.length);
  return { tone: 'warning', text: `${n} flag${n === 1 ? '' : 's'}` };
}

export function flagReasons(checks: Record<string, unknown> | null): string[] {
  if (!checks) return [];
  const out = new Set<string>();
  for (const v of Object.values(checks)) {
    const reasons = (v as { reasons?: unknown } | null)?.reasons;
    if (Array.isArray(reasons)) for (const r of reasons) if (typeof r === 'string') out.add(r);
  }
  return [...out];
}

/** MOD-6: the approve button is disabled with a reason when this reviewer gave the first approval. */
export function approveLock(item: Pick<ReviewQueueItem, 'rating' | 'approvals' | 'previewUrl'>, userId: string): string | null {
  if (!item.previewUrl) return "Can't approve without seeing it";
  if (item.rating === 'kids' && item.approvals.some((a) => a.stage === 'first' && a.reviewerId === userId)) return 'You approved this. Needs a different reviewer.';
  return null;
}

export function approvalsLabel(item: Pick<ReviewQueueItem, 'rating' | 'approvals'>): string | null {
  if (item.rating !== 'kids') return null;
  return `${item.approvals.length} of 2 approvals`;
}

/** Bulk is offered only for one collection or category with "Checks: Passed" (admin.md §2.4), never for second review. */
export function bulkAvailable(filter: { collection?: string; categoryId?: string; checks: 'passed' | 'all'; stage: string }): boolean {
  return Boolean(filter.collection || filter.categoryId) && filter.checks === 'passed' && filter.stage !== 'needs_second';
}

// ── bulk sample flow (SEED-7) ────────────────────────────────────────────────

export type BulkState =
  | { step: 'idle' }
  | { step: 'sampling'; token: string; total: number; sampleIds: string[]; decided: Record<string, 'approve' | 'reject' | 'send_back'> }
  | { step: 'off'; rejected: number; sample: number }
  | { step: 'confirm'; token: string; rest: number; sample: number }
  | { step: 'done'; approved: number; firstApprovals: number; skipped: number };

export type BulkEvent =
  | { type: 'sample'; token: string; total: number; sampleIds: string[] }
  | { type: 'decided'; id: string; decision: 'approve' | 'reject' | 'send_back' }
  | { type: 'result'; approved: number; firstApprovals: number; skipped: number }
  | { type: 'reset' };

/** Zero tolerance: any reject or send-back in the sample turns bulk off for the batch (BULK_SAMPLE_MAX_REJECTS = 0). */
export function bulkReducer(state: BulkState, ev: BulkEvent, maxRejects = 0): BulkState {
  switch (ev.type) {
    case 'reset':
      return { step: 'idle' };
    case 'sample':
      return { step: 'sampling', token: ev.token, total: ev.total, sampleIds: ev.sampleIds, decided: {} };
    case 'decided': {
      if (state.step !== 'sampling' || !state.sampleIds.includes(ev.id)) return state;
      const decided = { ...state.decided, [ev.id]: ev.decision };
      const rejected = Object.values(decided).filter((d) => d !== 'approve').length;
      if (rejected > maxRejects) return { step: 'off', rejected, sample: state.sampleIds.length };
      if (state.sampleIds.every((id) => decided[id] === 'approve')) return { step: 'confirm', token: state.token, rest: state.total - state.sampleIds.length, sample: state.sampleIds.length };
      return { ...state, decided };
    }
    case 'result':
      return { step: 'done', approved: ev.approved, firstApprovals: ev.firstApprovals, skipped: ev.skipped };
  }
}

export function bulkResultText(r: { approved: number; firstApprovals: number; skipped: number }): string {
  const parts = [`Approved ${r.approved}.`];
  if (r.firstApprovals) parts.push(`${r.firstApprovals} kids design${r.firstApprovals === 1 ? '' : 's'} now need a second reviewer.`);
  parts.push(`${r.skipped} skipped. Logged.`);
  return parts.join(' ');
}

export function bulkOffText(rejected: number, sample: number): string {
  return `You rejected ${rejected} of ${sample} in the sample, so bulk approval is off for this batch. Review the rest one by one, or take a new sample.`;
}
